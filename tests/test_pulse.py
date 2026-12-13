from base64 import b64decode, urlsafe_b64encode
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import socket
import ssl
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlsplit
import wave

from app import FIXTURE, Handler, export_audio_cache, load_audio_cache, peak_buyer_intent
from account_research import ResearchSession
from engine import simulate
from zoominfo import (
    NVIDIA_ID, OAUTH_REDIRECT, ROSTER_CACHE, SNAPSHOT_NAME, ZoomInfo, authorize_in_browser, company_snapshot,
    credit_report, exchange_code, refresh_nvidia, tls_context,
)


def get(path, host="127.0.0.1:8765", *, body=None, origin=None, session=None, fixture_only=False, audio_cache=None):
    class Connection:
        def makefile(self, mode, size):
            if body is None:
                return BytesIO(f"GET {path} HTTP/1.0\r\nHost: {host}\r\n\r\n".encode())
            payload = json.dumps(body).encode()
            return BytesIO((f"POST {path} HTTP/1.0\r\nHost: {host}\r\nOrigin: {origin}\r\n"
                            f"Content-Type: application/json\r\nContent-Length: {len(payload)}\r\n\r\n").encode() + payload)

        def sendall(self, data):
            output.write(data)

    class QuietHandler(Handler):
        def log_message(self, format, *args):
            pass

    output = BytesIO()
    server = SimpleNamespace(server_port=8765, account_research=session, fixture_only=fixture_only,
                             audio_cache=audio_cache)
    QuietHandler(Connection(), ("127.0.0.1", 1), server)
    headers, payload = output.getvalue().split(b"\r\n\r\n", 1)
    return int(headers.split()[1]), payload


class ScenarioTests(unittest.TestCase):
    def test_decay_signs_and_depth(self):
        results = simulate(FIXTURE, "nvda", "Technology disruption", 0.8, 2, 0.35)
        self.assertEqual(results, simulate(FIXTURE, "nvda", "Technology disruption", 0.8, 2, 0.35))
        self.assertEqual(len({row["id"] for row in results}), len(results))
        self.assertTrue(any(row["hop"] == 2 for row in results))
        for row in results:
            self.assertLess(abs(row["impact"]), 0.8)
            self.assertNotEqual(row["id"], "nvda")
            self.assertEqual(len(set(row["path"])), row["hop"] + 1)
            self.assertLessEqual(row["interval"][0], row["impact"])
            self.assertGreaterEqual(row["interval"][1], row["impact"])
            self.assertEqual(row["evidence"], [edge["type"] for edge in row["pathDetails"]])
            self.assertEqual(len(row["pathDetails"]), row["hop"])
            self.assertEqual(row["pathDetails"][-1]["impact"], row["impact"])
            self.assertLess(row["impact"], 0)
            hops = [abs(edge["impact"]) for edge in row["pathDetails"]]
            self.assertTrue(all(later < earlier for earlier, later in zip(hops, hops[1:])))
        lead = results[0]
        self.assertEqual(lead["company"], "Microsoft")
        self.assertEqual(lead["pathNames"], ["NVIDIA", "Microsoft"])
        self.assertAlmostEqual(lead["pathDetails"][0]["weight"], 0.86)
        self.assertIn("accelerator availability", lead["evidenceToCheck"])

    def test_explicit_direction_changes_the_sign_once_and_preserves_magnitude(self):
        args = (FIXTURE, "nvda", "Technology disruption", .8, 3, .35)
        down = simulate(*args, direction="downside")
        up = simulate(*args, direction="upside")
        self.assertTrue(any(row["hop"] == 3 for row in up))
        self.assertEqual([row["path"] for row in down], [row["path"] for row in up])
        self.assertEqual([row["impact"] for row in down], [-row["impact"] for row in up])
        self.assertTrue(all(edge["coefficient"] > 0 for row in up for edge in row["pathDetails"]))

    def test_validation_shortlist_is_limited_to_five_high_exposure_direct_accounts(self):
        rows = simulate(FIXTURE, "nvda", "Technology disruption", .8, 2, .35)
        shortlist = [row for row in rows if row["actionPlan"]["priority"] == "Validate this week"]
        self.assertEqual(len(shortlist), 5)
        self.assertTrue(all(row["hop"] == 1 and abs(row["impact"]) >= .35 for row in shortlist))
        self.assertIn("accelerator alternatives", shortlist[0]["actionPlan"]["holdIf"])
        minor = simulate(FIXTURE, "nvda", "Technology disruption", .05, 2, .35)
        self.assertTrue(all(row["actionPlan"]["priority"] != "Validate this week" for row in minor))

    def test_zero_magnitude_and_uncertainty(self):
        results = simulate(FIXTURE, "snow", "Demand surge", 0, 4, 0)
        self.assertTrue(results)
        self.assertTrue(all(row["impact"] == 0 and row["interval"] == [0, 0] for row in results))

    def test_featured_scenarios_reach_other_sectors(self):
        sectors = {company["id"]: company["industry"] for company in FIXTURE["companies"]}
        self.assertEqual(len(sectors), 50)
        self.assertEqual(len(set(sectors.values())), 6)
        self.assertTrue(all(edge["from"] in sectors and edge["to"] in sectors and
                            edge["evidence"]["url"].startswith("https://") for edge in FIXTURE["edges"]))
        self.assertEqual({edge[side] for edge in FIXTURE["edges"] for side in ("from", "to")}, set(sectors))
        self.assertEqual(len({frozenset((edge["from"], edge["to"])) for edge in FIXTURE["edges"]}), len(FIXTURE["edges"]))
        cases = [
            ("nvda", "Technology disruption", 0.8, 2, 0.35),
            ("tm", "Demand surge", 0.7, 3, 0.30),
            ("mdt", "Geographic expansion", 0.65, 3, 0.40),
        ]
        for origin, event, magnitude, depth, uncertainty in cases:
            with self.subTest(event=event):
                results = simulate(FIXTURE, origin, event, magnitude, depth, uncertainty)
                self.assertTrue(any(sectors[result["id"]] != sectors[origin] for result in results))
                self.assertTrue(all(result["path"][0] == origin and result["opportunity"] for result in results))
                self.assertTrue(all(edge["source"]["publisher"] for row in results for edge in row["pathDetails"]))

    def test_scenario_without_documented_connections_stays_empty(self):
        disconnected = {**FIXTURE, "edges": [
            edge for edge in FIXTURE["edges"] if "schw" not in (edge["from"], edge["to"])
        ]}
        self.assertEqual(simulate(disconnected, "schw", "Demand surge", 1, 3, 0.35), [])

    def test_buyer_intent_uses_the_recent_valid_peak_at_refresh(self):
        account = {
            "signalRefresh": {"retrievedAt": "2026-12-11T18:00:00Z"},
            "intent": [
                {"date": "2026-12-04", "score": 88},
                {"date": "2026-11-12", "score": 91},
                {"date": "2026-11-11", "score": 98},
                {"date": "2026-12-12", "score": 96},
                {"date": "2026-12-10", "score": 120},
            ],
        }
        self.assertEqual(peak_buyer_intent(account), 0.91)
        self.assertIsNone(peak_buyer_intent({"intent": account["intent"]}))

    def test_custom_scenario_filters_edges_and_changes_direction(self):
        title = "Azure region expansion"
        rows = simulate(FIXTURE, "msft", "Technology disruption", .8, 2, .35, title=title,
                        direction="upside", relationship="Technology supply")
        self.assertTrue(rows)
        self.assertTrue(all(r["impact"] > 0 and title in r["actionPlan"]["whyNow"] for r in rows))
        self.assertTrue(all(e["type"] == "Technology supply" for r in rows for e in r["pathDetails"]))
        with self.assertRaises(ValueError):
            simulate(FIXTURE, "msft", "Technology disruption", .8, 2, .35, relationship="invented")

    def test_wrong_parameters(self):
        for arguments in [("bad", "Demand surge", 0.8, 2, 0.35),
                          ("nvda", "Demand surge", float("nan"), 2, 0.35),
                          ("nvda", "Demand surge", 0.8, 5, 0.35)]:
            with self.subTest(arguments=arguments), self.assertRaises(ValueError):
                simulate(FIXTURE, *arguments)

    def test_action_plans_reflect_event_company_and_impact(self):
        def lead(event, magnitude):
            result = simulate(FIXTURE, "nvda", event, magnitude, 2, 0.35)
            return next(row["actionPlan"] for row in result if row["id"] == "msft")

        major = lead("Technology disruption", 0.8)
        minor = lead("Technology disruption", 0)
        demand = lead("Demand surge", 0.8)
        self.assertIn("Microsoft", major["whyNow"])
        self.assertIn("operating pressure", major["whyNow"])
        self.assertIn("capacity shortfall", major["decisionGate"])
        self.assertIn("qualifying an alternate supplier", major["steps"][2]["action"])
        self.assertIn("potential upside", demand["whyNow"])
        self.assertNotEqual(major["objective"], demand["objective"])
        self.assertNotEqual(major["priority"], minor["priority"])
        self.assertEqual(len(major["steps"]), 3)


class RouteTests(unittest.TestCase):
    def test_review_serves_matched_stereo_arrangements(self):
        code, body = get("/recordings/manifest.json", fixture_only=True)
        self.assertEqual(code, 200)
        mixes = json.loads(body)
        self.assertEqual(set(mixes), {"nvidia", "microsoft-before", "microsoft-after"})
        before, after = (mixes[f"microsoft-{mode}"] for mode in ("before", "after"))
        self.assertEqual((before["bpm"], before["key"]), (after["bpm"], after["key"]))
        self.assertNotEqual(before["patterns"], after["patterns"])
        for name, mix in mixes.items():
            with self.subTest(mix=name):
                code, content = get(f"/sample/rendered/{name}", fixture_only=True)
                self.assertEqual(code, 200)
                with wave.open(BytesIO(content), "rb") as audio:
                    self.assertEqual(audio.getnchannels(), 2)
                    duration = len(mix["patterns"]) * 240 / mix["bpm"]
                    self.assertAlmostEqual(audio.getnframes() / audio.getframerate(), duration, places=4)

    def test_review_audio_cache_preserves_playback_inputs(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            wav = root / "source.wav"
            with wave.open(str(wav), "wb") as audio:
                audio.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
                audio.writeframes(bytes(8000 * 2 * 5))
            instrument = {"id": "test", "genre": "House", "role": "kick"}
            unsupported = {**instrument, "id": "unsupported"}
            invalid_wav = root / "unsupported.wav"
            invalid_wav.write_bytes(b"not a WAV")
            with patch("app.catalog", return_value={}), patch("app.playback_bank", return_value={}), \
                 patch("app.available_instruments", return_value=[instrument, unsupported]), \
                 patch("app.instrument_library", return_value={"test": {**instrument, "path": wav},
                       "unsupported": {**unsupported, "path": invalid_wav}}):
                local = get("/sample/instrument/test")
                self.assertEqual(local[0], 200)
                self.assertEqual(get("/sample/instrument/unsupported")[0], 404)
                count, size, unavailable = export_audio_cache(root / "cache")
                self.assertEqual((count, size, unavailable), (1, len(local[1]), 1))
            wav.unlink()
            cache = load_audio_cache(root / "cache")
            code, payload = get("/api/state", fixture_only=True, audio_cache=cache)
            self.assertEqual(code, 200)
            state = json.loads(payload)
            self.assertTrue(state["cachedAudio"])
            self.assertEqual(state["companies"], FIXTURE["companies"])
            self.assertEqual(state["instruments"], [instrument, unsupported])
            self.assertEqual(get("/sample/instrument/test", fixture_only=True, audio_cache=cache), local)
            self.assertEqual(get("/sample/instrument/unknown", fixture_only=True, audio_cache=cache)[0], 404)
            self.assertEqual(get("/sample/instrument/unsupported", fixture_only=True, audio_cache=cache)[0], 404)

    def test_review_loads_compact_audio_cache(self):
        import hashlib

        with TemporaryDirectory() as directory:
            root = Path(directory)
            slot = "house-1/full"
            (root / "manifest.json").write_text(json.dumps({
                "version": 1, "extension": ".m4a", "slots": [slot], "state": {},
            }))
            (root / (hashlib.sha256(slot.encode()).hexdigest() + ".m4a")).write_bytes(b"cache payload")
            cache = load_audio_cache(root)
            self.assertEqual(get("/sample/" + slot, fixture_only=True, audio_cache=cache),
                             (200, b"cache payload"))

    def test_review_mode_uses_fixtures_even_when_private_services_are_configured(self):
        blocked = ("read_json", "credit_report", "catalog", "playback_bank", "available_instruments",
                   "instrument_library", "saved_brief", "oauth_sign_in")
        with patch.multiple("app", **{name: Mock(side_effect=AssertionError(name)) for name in blocked}):
            code, payload = get("/api/state", fixture_only=True)
            self.assertEqual(code, 200)
            state = json.loads(payload)
            self.assertTrue(state["reviewMode"])
            self.assertEqual(state["companies"], FIXTURE["companies"])
            self.assertFalse(state["localAudio"])
            self.assertEqual(state["packs"], [])
            self.assertEqual(state["instruments"], [])
            code, payload = get("/api/diagnostics", fixture_only=True)
            self.assertEqual(code, 200)
            self.assertEqual(set(json.loads(payload)),
                             {"reviewMode", "companyCount", "documentedRelationships", "connectedCompanies"})
            code, payload = get("/api/scenario?origin=nvda&event=Technology+disruption"
                                "&magnitude=.8&depth=2&uncertainty=.35", fixture_only=True)
            self.assertEqual(code, 200)
            self.assertEqual(json.loads(payload)["results"][0]["id"], "msft")
            self.assertEqual(get("/guide/pulse.jpg", fixture_only=True)[0], 404)
            self.assertEqual(get("/sample/instrument/test", fixture_only=True)[0], 404)
            self.assertEqual(get("/api/account-research?company=msft", fixture_only=True)[0], 403)
            for endpoint in ("/api/account-research", "/api/account-research/connect"):
                self.assertEqual(get(endpoint, body={}, origin="http://127.0.0.1:8765", fixture_only=True)[0], 403)

    def test_account_research_cache_and_confirmed_post(self):
        endpoint = "/api/account-research"
        with TemporaryDirectory() as root:
            private = Path(root)
            (private / "company-ids.json").write_text('{"companyIds":{"msft":"24904409"}}')
            client = Mock()
            client.discover_tools.return_value = [{"name": "account_research", "inputSchema": {
                "properties": {"query": {"type": "string"}, "zoominfoCompanyId": {"type": "integer"}},
                "required": ["query", "zoominfoCompanyId"],
            }}]
            client.send.return_value = {"content": [{"type": "text", "text": "Check GPU allocation."}]}
            session = ResearchSession(client)
            args = {"company": "msft", "origin": "nvda", "event": "Technology disruption", "direction": "downside"}
            approved = {**args, "confirmCreditUse": True, "question": "Which workloads could move?"}
            with patch("app.PRIVATE", private):
                self.assertEqual(get(endpoint, body=approved, origin="https://example.com", session=session)[0], 403)
                self.assertEqual(get(endpoint, body=args, origin="http://127.0.0.1:8765", session=session)[0], 400)
                client.send.assert_not_called()
                code, body = get(endpoint, body=approved, origin="http://127.0.0.1:8765", session=session)
                self.assertEqual(code, 200)
                self.assertEqual(json.loads(body)["brief"]["body"], "Check GPU allocation.")
                self.assertEqual(client.send.call_args.args[1]["arguments"]["zoominfoCompanyId"], 24904409)
                self.assertIn("Which workloads could move?", client.send.call_args.args[1]["arguments"]["query"])
                code, body = get(endpoint + "?company=msft&origin=nvda&event=Technology+disruption&direction=downside")
                self.assertEqual(code, 200)
                self.assertEqual(json.loads(body)["brief"]["body"], "Check GPU allocation.")
                self.assertEqual(client.send.call_count, 1)

    def test_research_connect_checks_origin_and_does_not_run_research(self):
        endpoint = "/api/account-research/connect"
        args = {"clientId": "test-id", "clientSecret": "test-secret"}
        with patch("app.oauth_sign_in", return_value="session-token") as authorize, patch("app.ResearchSession") as session:
            self.assertEqual(get(endpoint, body=args, origin="http://example.com")[0], 403)
            authorize.assert_not_called()
            status, body = get(endpoint, body=args, origin="http://127.0.0.1:8765")
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body), {"enabled": True})
            authorize.assert_called_once_with("test-id", "test-secret", browser_return=True)
            session.return_value.run.assert_not_called()
    def test_live_roster_keeps_unavailable_company_fields_empty(self):
        with TemporaryDirectory() as root:
            private = Path(root)
            cache = private / ROSTER_CACHE
            cache.mkdir()
            (cache / "msft.json").write_text(json.dumps({
                "providerId": "24904409", "retrievedAt": "2026-12-10T21:00:00Z",
                "revenue": 300_000_000_000, "employees": 220_000,
            }))
            with patch("app.PRIVATE", private):
                _, body = get("/api/state")
            state = json.loads(body)
            companies = {company["id"]: company for company in state["companies"]}
            self.assertEqual(state["mode"], "live")
            self.assertEqual(companies["msft"]["revenue"], 300)
            self.assertEqual(companies["msft"]["employees"], 220_000)
            self.assertIsNone(companies["msft"]["intent"])
            self.assertIsNone(companies["nvda"]["revenue"])

    def test_assets_and_state(self):
        for path in ["/", "/style.css", "/audio.js", "/network.js", "/app.js", "/api/diagnostics"]:
            with self.subTest(path=path):
                code, payload = get(path)
                self.assertEqual(code, 200)
                self.assertTrue(payload)
        code, data = get("/api/state")
        self.assertEqual(code, 200)
        data = json.loads(data)
        self.assertEqual(len(data["companies"]), 50)
        self.assertEqual(len(data["events"]), 8)

    def test_scenario_and_rejections(self):
        code, data = get("/api/scenario?origin=nvda&event=Demand%20surge&magnitude=.8&depth=2&uncertainty=.35")
        self.assertEqual(code, 200)
        self.assertTrue(json.loads(data)["results"])
        self.assertEqual(get("/api/scenario")[0], 400)
        query = "/api/scenario?origin=msft&event=Technology%20disruption&magnitude=.8&depth=2&uncertainty=.35"
        code, body = get(query + "&title=Azure%20delay&direction=downside&relationship=Technology%20supply")
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(body)["title"], "Azure delay")
        self.assertEqual(get(query + "&direction=sideways")[0], 400)
        self.assertEqual(get("/sample/../../.env")[0], 404)
        self.assertEqual(get("/", "example.invalid:8765")[0], 403)

    def test_diagnostics_handle_a_bad_snapshot_and_ledger_entry(self):
        with TemporaryDirectory() as root:
            private = Path(root)
            snapshot = private / SNAPSHOT_NAME
            ledger = private / "credit-ledger.jsonl"
            snapshot.write_text('[')
            ledger.write_text(
                '{"time":"2026-12-09T12:00:00+00:00","operation":"search_companies",'
                '"outcome":"started","estimatedData":0,"estimatedAI":0}\n'
                '{"time":"2026-12-09T12:01:00+00:00","operation":"search_companies",'
                '"outcome":"succeeded","estimatedData":0,"estimatedAI":0}\n'
                '{"malformed":'
            )
            with patch("app.PRIVATE", private), patch("app.LEDGER", ledger):
                self.assertEqual(json.loads(get("/api/state")[1])["mode"], "fixture")
                status, payload = get("/api/diagnostics")
                self.assertEqual(status, 200)
                data = json.loads(payload)
                self.assertEqual(data["cachedProfiles"], [])
                self.assertEqual(data["credits"]["attempts"], 1)
                self.assertEqual(data["credits"]["completed"], 1)
                self.assertEqual(data["credits"]["ignoredEntries"], 1)

                snapshot.write_text(json.dumps({
                    "providerId": NVIDIA_ID, "retrievedAt": "2026-12-09T12:00:00Z",
                    "revenue": "Infinity", "employees": "36000", "token": "private",
                }))
                status, payload = get("/api/state")
                self.assertEqual(status, 200)
                saved = json.loads(payload)
                self.assertEqual(saved["mode"], "mixed")
                profile = next(company for company in saved["companies"] if company["id"] == "nvda")
                self.assertEqual(profile["employees"], 36000)
                self.assertTrue(all(profile[field] is None for field in ("revenue", "growth", "intent")))
                self.assertNotIn("token", profile["provenance"])
                cache = json.loads(get("/api/diagnostics")[1])["cachedProfiles"]
                self.assertEqual(cache[0]["fields"], ["employees"])

    def test_mixer_uses_curated_genres_and_sample_modes(self):
        sources = {
            "Air /loops/music loops/002_124_music_loop_drivetime_Am.wav": ("house-air", "House", True, True),
            "Lofi & Chill - Part 2- Zenhiser/001 (a) Synth Loop 88bpm Em.wav": ("lofi-chill-2", "Lo-fi", False, True),
            "Subterra - Deep House - Zenhiser/006_124_stem_drums_burn_Am.wav": ("house-1", "House", False, True),
            "DEVMELODIES copy/001_Full_Loop_140bpm_G_Minor.wav": ("edm-devmelodies", "EDM", True, False),
            "Dusty - Part 1 - Zenhiser/001 Full Mix Loop 104bpm C Minor.wav": ("trap-dusty", "Trap", True, False),
            "Future Garage - Part 2 - Zenhiser/FUTUREGARAGE - Loops - Full Mix/001 Full Mix 134bpm Cm.wav":
                ("garage-2", "Future garage", True, False),
        }
        with TemporaryDirectory() as root, patch.dict(os.environ, {"PULSE_SAMPLE_ROOT": root}):
            for relative in sources:
                destination = Path(root) / relative
                destination.parent.mkdir(parents=True, exist_ok=True)
                with wave.open(str(destination), "wb") as audio:
                    audio.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
                    audio.writeframes(bytes(2 * 8000 * 60))
            code, data = get("/api/state")
            self.assertEqual(code, 200)
            packs = {pack["id"]: pack for pack in json.loads(data)["packs"]}
            self.assertEqual(set(packs), {values[0] for values in sources.values()})
            for identifier, genre, full, kit in sources.values():
                with self.subTest(identifier=identifier):
                    pack = packs[identifier]
                    self.assertEqual((pack["genre"], pack["full"], pack["kit"]), (genre, full, kit))
                    self.assertNotIn("assets", pack)
                    for role in pack["roles"]:
                        status, payload = get(f"/sample/{identifier}/{role}")
                        self.assertEqual(status, 200)
                        with wave.open(BytesIO(payload), "rb") as audio:
                            self.assertEqual(audio.getnframes(), round(16 * 8000 * 240 / pack["bpm"]))


class ZoomInfoTests(unittest.TestCase):
    def test_roster_refresh_preserves_completed_profile_when_provider_fails(self):
        with TemporaryDirectory() as root:
            private = Path(root)
            roster = private / "roster.json"
            roster.write_text(json.dumps({"one": "one.example", "two": "two.example"}))
            first = [{"id": "123", "attributes": {"website": "one.example", "employeeCount": "50"}}]
            limited = HTTPError("https://mcp.zoominfo.com/mcp", 429, "limited", None, None)
            with (patch("zoominfo.ROSTER", roster), patch("zoominfo.PRIVATE", private),
                  patch("zoominfo.LEDGER", private / "ledger.jsonl"), patch("zoominfo.sleep"),
                  patch.object(ZoomInfo, "check_company_search"),
                  patch.object(ZoomInfo, "company_rows", side_effect=[first, limited]),
                  self.assertRaisesRegex(RuntimeError, "rate-limit")):
                refresh_nvidia("test-token", all_companies=True)
            first_saved = json.loads((private / ROSTER_CACHE / "one.json").read_text())
            self.assertEqual(first_saved["employees"], 50)
            self.assertFalse((private / ROSTER_CACHE / "two.json").exists())

    def test_roster_search_uses_verified_id_when_company_domain_is_shared(self):
        rows = [
            {"id": "123", "attributes": {"website": "https://www.example.com/", "employeeCount": "50"}},
            {"id": "456", "attributes": {"website": "example.com", "employeeCount": "120"}},
        ]
        self.assertIsNone(company_snapshot(rows, "example.com"))
        record = company_snapshot(rows, "example.com", expected_id="456")
        self.assertEqual(record["employees"], 120)

    def test_oauth_callback_rejects_wrong_state_and_uses_pkce(self):
        with patch("zoominfo.HTTPServer") as server, patch("zoominfo.webbrowser.open", return_value=True) as browser:
            def request(path, status):
                callback_type = server.call_args.args[1]
                callback = object.__new__(callback_type)
                callback.path = path
                callback.headers = {"Host": "localhost:8080"}
                callback.wfile = BytesIO()
                callback.send_error = unittest.mock.Mock()
                callback.send_response = unittest.mock.Mock()
                callback.send_header = unittest.mock.Mock()
                callback.end_headers = unittest.mock.Mock()
                callback.do_GET()
                if status == 400:
                    callback.send_error.assert_called_once_with(400, "Invalid sign-in state")
                else:
                    callback.send_response.assert_called_once_with(200)
                    self.assertNotIn(b"valid-code", callback.wfile.getvalue())

            requests = iter([
                ("/callback?code=wrong&state=unrelated", 400),
                ("/callback?code=valid-code&state=expected", 200),
            ])
            server.return_value.handle_request.side_effect = lambda: request(*next(requests))
            verifier = "test-verifier"
            self.assertEqual(authorize_in_browser("test-client", verifier, "expected"), "valid-code")
            server.assert_called_once()
            self.assertEqual(server.call_args.args[0], ("127.0.0.1", 8080))
            url = urlsplit(browser.call_args.args[0])
            params = parse_qs(url.query)
            challenge = urlsafe_b64encode(sha256(verifier.encode()).digest()).decode().rstrip("=")
            self.assertEqual((url.scheme, url.hostname), ("https", "api.zoominfo.com"))
            self.assertNotIn("scope", params)
            self.assertEqual(params["code_challenge"], [challenge])
            self.assertEqual(params["redirect_uri"], [OAUTH_REDIRECT])

    def test_oauth_exchange_sends_secret_only_to_zoominfo_and_returns_access_token(self):
        reply = BytesIO(b'{"access_token":"new-access","id_token":"different-token"}')
        with patch("zoominfo.build_opener") as opener:
            opener.return_value.open.return_value = reply
            token = exchange_code("test-app", "test-secret", "one-time-code", "test-verifier")
            request = opener.return_value.open.call_args.args[0]
        self.assertEqual(token, "new-access")
        self.assertEqual(request.full_url, "https://api.zoominfo.com/gtm/oauth/v1/token")
        self.assertEqual(b64decode(request.get_header("Authorization").split()[1]), b"test-app:test-secret")
        form = parse_qs(request.data.decode())
        self.assertEqual(form["code"], ["one-time-code"])
        self.assertEqual(form["code_verifier"], ["test-verifier"])
        self.assertNotIn("test-secret", request.data.decode())

    def test_mcp_oauth_uses_discovered_endpoints(self):
        with (patch("zoominfo.HTTPServer") as server, patch("zoominfo.webbrowser.open", return_value=True) as browser,
              patch("zoominfo.build_opener") as opener):
            def complete_sign_in():
                callback = object.__new__(server.call_args.args[1])
                callback.path = "/callback?code=one-time-code&state=expected"
                callback.headers = {"Host": "localhost:8080"}
                callback.wfile = BytesIO()
                callback.send_response = unittest.mock.Mock()
                callback.send_header = unittest.mock.Mock()
                callback.end_headers = unittest.mock.Mock()
                callback.do_GET()

            server.return_value.handle_request.side_effect = complete_sign_in
            code = authorize_in_browser("test-app", "test-verifier", "expected", mcp_oauth=True)
            authorize_url = urlsplit(browser.call_args.args[0])
            self.assertEqual((authorize_url.hostname, authorize_url.path), ("mcp.zoominfo.com", "/oauth/authorize"))
            opener.return_value.open.return_value = BytesIO(b'{"access_token":"new-access"}')
            self.assertEqual(exchange_code("test-app", "test-secret", code, "test-verifier", mcp_oauth=True),
                             "new-access")
            self.assertEqual(opener.return_value.open.call_args.args[0].full_url,
                             "https://okta-login.zoominfo.com/oauth2/default/v1/token")

    def test_connection_check_only_discovers_tools(self):
        replies = [{"protocolVersion": "2025-03-26"}, {}, {"tools": [{"name": "search_companies"}]}]
        with (patch.object(ZoomInfo, "send", side_effect=replies) as send,
              patch("zoominfo.ledger_entry") as ledger, patch("zoominfo.save_snapshot") as snapshot):
            self.assertTrue(refresh_nvidia("test-token", check_connection=True))
        self.assertEqual([call.args[0] for call in send.call_args_list],
                         ["initialize", "notifications/initialized", "tools/list"])
        ledger.assert_not_called()
        snapshot.assert_not_called()

    def test_refresh_makes_one_non_redeeming_search_and_preserves_snapshot_on_rate_limit(self):
        replies = [
            {"protocolVersion": "2025-03-26"}, {},
            {"tools": [{"name": "search_companies", "inputSchema": {
                "properties": dict.fromkeys(("redeem", "companyWebsite", "pageSize"), {}),
            }}, {"name": "enrich_company"}]},
            {"structuredContent": {"data": [{"id": NVIDIA_ID, "attributes": {"revenue": "130000000000"}}]}},
        ]
        with TemporaryDirectory() as root:
            private = Path(root)
            ledger = private / "credit-ledger.jsonl"
            snapshot = private / SNAPSHOT_NAME
            with (patch("zoominfo.PRIVATE", private), patch("zoominfo.LEDGER", ledger),
                  patch.object(ZoomInfo, "send", side_effect=replies) as send):
                refresh_nvidia("test-token")
                calls = [call.args[1] for call in send.call_args_list if call.args[0] == "tools/call"]
                self.assertEqual(calls, [{"name": "search_companies", "arguments": {
                    "companyWebsite": "nvidia.com", "redeem": False, "pageSize": 3,
                }}])
                self.assertEqual(json.loads(snapshot.read_text())["revenue"], 130000000000)
                saved = snapshot.read_bytes()
                send.side_effect = HTTPError("https://example.invalid", 429, "limited", None, None)
                with self.assertRaisesRegex(RuntimeError, "rate-limit"):
                    refresh_nvidia("test-token")
                self.assertEqual(snapshot.read_bytes(), saved)
                report = credit_report(ledger)
                self.assertEqual(report["completed"], 2)
                self.assertEqual(report["estimated"], {"data": 0, "ai": 0})
                self.assertIsNone(report["confirmed"])
                self.assertFalse(report["paidOperationsEnabled"])
                self.assertEqual(report["latest"]["reason"], "rate-limit")
                self.assertEqual(report["latest"]["stage"], "initialize")
                self.assertEqual(report["latest"]["httpStatus"], 429)

    def test_network_failures_report_only_a_safe_category_and_stage(self):
        for error, category in (
            (URLError(ssl.SSLCertVerificationError("private example")), "tls"),
            (URLError(socket.gaierror("private example")), "dns"),
            (TimeoutError("private example"), "timeout"),
        ):
            with self.subTest(category=category), TemporaryDirectory() as root:
                ledger = Path(root) / "credit-ledger.jsonl"
                with (patch("zoominfo.LEDGER", ledger), patch.object(ZoomInfo, "send", side_effect=error),
                      self.assertRaisesRegex(RuntimeError, f"^{category} during initialize$")):
                    refresh_nvidia("test-token")
                self.assertNotIn("private example", ledger.read_text())

    def test_mac_tls_fallback_uses_the_os_bundle_without_disabling_verification(self):
        context = unittest.mock.Mock()
        context.cert_store_stats.return_value = {"x509_ca": 0}
        verify_paths = ssl.DefaultVerifyPaths(None, None, "SSL_CERT_FILE", "", "SSL_CERT_DIR", "")
        with TemporaryDirectory() as root:
            bundle = Path(root) / "cert.pem"
            bundle.touch()
            with (patch("zoominfo.sys.platform", "darwin"), patch("zoominfo.MAC_CA_BUNDLE", bundle),
                  patch("zoominfo.ssl.create_default_context", return_value=context) as create,
                  patch("zoominfo.ssl.get_default_verify_paths", return_value=verify_paths),
                  patch.dict(os.environ, {}, clear=True)):
                self.assertIs(tls_context(), context)
                create.assert_called_once_with()
                context.load_verify_locations.assert_called_once_with(cafile=str(bundle))

    def test_unexpected_tool_schema_stops_before_search(self):
        replies = [
            {"protocolVersion": "2025-03-26"}, {},
            {"tools": [{"name": "search_companies", "inputSchema": {"properties": {}}}]},
        ]
        with patch.object(ZoomInfo, "send", side_effect=replies) as send:
            with self.assertRaisesRegex(RuntimeError, "schema"):
                ZoomInfo("test-token").search_nvidia()
            self.assertEqual(send.call_count, 3)

    def test_forbidden_initialize_stops_before_provider_search(self):
        with TemporaryDirectory() as root:
            ledger = Path(root) / "credit-ledger.jsonl"
            error = HTTPError("https://example.invalid", 403, "forbidden", None, None)
            with (patch("zoominfo.LEDGER", ledger),
                  patch.object(ZoomInfo, "send", side_effect=error) as send,
                  self.assertRaisesRegex(RuntimeError, "^access-denied during initialize, HTTP 403$")):
                refresh_nvidia("test-token")
            send.assert_called_once()
            self.assertEqual(send.call_args.args[0], "initialize")
            self.assertEqual(credit_report(ledger)["latest"]["reason"], "access-denied")

    def test_forbidden_response_preserves_support_identifiers_without_the_body(self):
        with TemporaryDirectory() as root:
            ledger = Path(root) / "credit-ledger.jsonl"
            response = BytesIO(b'{"error":{"code":"ZI0002","requestId":"req_test123","message":"private data"}}')
            error = HTTPError("https://example.invalid", 403, "forbidden", {}, response)
            with (patch("zoominfo.LEDGER", ledger), patch.object(ZoomInfo, "send", side_effect=error),
                  self.assertRaisesRegex(RuntimeError, "code ZI0002, request ID req_test123")):
                refresh_nvidia("test-token")
            entry = json.loads(ledger.read_text().splitlines()[-1])
            self.assertEqual(entry["providerCode"], "ZI0002")
            self.assertEqual(entry["requestId"], "req_test123")
            self.assertNotIn("private data", ledger.read_text())

    def test_opt_in_support_trace_includes_initialize_and_redacts_credentials(self):
        with TemporaryDirectory() as root:
            directory = Path(root)
            response = BytesIO(b'{"error":{"message":"Rejected Bearer test-token","requestId":"req_test123"}}')
            error = HTTPError("https://mcp.zoominfo.com/mcp", 403, "forbidden",
                              {"CF-Ray": "trace-at-gateway", "Set-Cookie": "private-cookie"}, response)
            with (patch("zoominfo.LEDGER", directory / "credit-ledger.jsonl"),
                  patch("zoominfo.build_opener") as opener,
                  self.assertRaisesRegex(RuntimeError, "HTTP 403")):
                opener.return_value.open.side_effect = error
                refresh_nvidia("test-token", capture_error=True)
            [report] = directory.glob("zoominfo-support-*.json")
            contents = report.read_text()
            trace = json.loads(contents)
            self.assertEqual(trace["request"]["body"]["method"], "initialize")
            self.assertNotIn("MCP-Protocol-Version", trace["request"]["headers"])
            sent_request = opener.return_value.open.call_args.args[0]
            self.assertEqual(sent_request.get_header("User-agent"), "project-pulse/0.1.0")
            self.assertEqual(trace["request"]["headers"]["User-Agent"], "project-pulse/0.1.0")
            self.assertEqual(trace["response"]["headers"]["CF-Ray"], "trace-at-gateway")
            self.assertEqual(trace["response"]["error"]["requestId"], "req_test123")
            self.assertEqual(trace["response"]["error"]["message"], "Rejected Bearer [REDACTED]")
            self.assertEqual(report.stat().st_mode & 0o777, 0o600)
            self.assertNotIn("test-token", contents)
            self.assertNotIn("private-cookie", contents)


if __name__ == "__main__":
    unittest.main()
