export function sectorLayout(companies) {
  const groups = new Map();
  for (const company of companies) {
    if (!groups.has(company.industry)) groups.set(company.industry, []);
    groups.get(company.industry).push(company);
  }
  const areas = [];
  const positions = new Map();
  let rowY = 12;
  let rowHeight = 0;
  for (const [index, [sector, members]] of [...groups.entries()].entries()) {
    const column = index % 3;
    if (column === 0 && index > 0) {
      rowY += rowHeight + 12;
      rowHeight = 0;
    }
    const x = 12 + column * 262;
    const height = 44 + Math.ceil(members.length / 3) * 49;
    rowHeight = Math.max(rowHeight, height);
    areas.push({ sector, x, y: rowY, width: 252, height });
    members.forEach(({ id }, position) => positions.set(id, [
      x + 43 + (position % 3) * 83, rowY + 52 + Math.floor(position / 3) * 49,
    ]));
  }
  return { areas, positions, height: rowY + rowHeight + 12 };
}

export function pathViewBox(layout, path) {
  const points = path.map((id) => layout.positions.get(id)).filter(Boolean);
  if (points.length < 2) return [0, 0, 800, layout.height];
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const width = Math.min(800, Math.max(365, right - left + 116));
  const height = Math.min(layout.height, Math.max(225, bottom - top + 116));
  return [Math.max(0, Math.min(800 - width, (left + right - width) / 2)),
    Math.max(0, Math.min(layout.height - height, (top + bottom - height) / 2)), width, height];
}

const TOP_PATHS = 5;
export const relationshipKey = (left, right) => [left, right].sort().join('/');

export function scenarioMap(rows, selected, focused, showAll) {
  const ranked = [...rows].sort((left, right) => Math.abs(right.impact) - Math.abs(left.impact));
  const leaders = ranked.slice(0, TOP_PATHS);
  const visible = focused && selected ? [selected] : showAll ? ranked : leaders;
  const paths = selected && !visible.includes(selected) ? [...visible, selected] : visible;
  const outcomes = new Map(rows.map(({ id, impact }) => [id, impact]));
  const edges = new Map();
  const nodes = new Map();
  for (const row of paths) {
    nodes.set(row.id, row.impact);
    row.path.slice(1).forEach((to, index) => {
      const from = row.path[index];
      const impact = row.pathDetails?.[index]?.impact ?? (to === row.id ? row.impact : 0);
      const key = relationshipKey(from, to);
      const previous = edges.get(key);
      if (!previous || Math.abs(impact) > Math.abs(previous.impact)) edges.set(key, { from, to, impact });
      nodes.set(to, outcomes.get(to) ?? impact);
    });
  }
  return { edges, nodes, count: paths.length };
}

export function impactStyle(impact) {
  const magnitude = Math.min(1, Math.abs(impact));
  return { opacity: 0.16 + 0.82 * magnitude, width: 0.9 + 3.5 * magnitude };
}
