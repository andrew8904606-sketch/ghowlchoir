// One match per distinct term and file. Keywords are consulted only after a name miss.
/**
 * @template {{filename: string, keywords?: string[]}} T
 * @param {T[]} resources
 * @param {string} query
 * @returns {{resource: T, hits: {term: string, source: string}[], order: number}[]}
 */
export function searchResources(resources, query) {
  const terms = [...new Set(query.split(/[,，]/).map(t => t.trim()).filter(Boolean))];
  return resources.map((resource, order) => {
    const hits = terms.flatMap(term => {
      if (resource.filename.includes(term)) return [{ term, source: "filename" }];
      if (resource.archiveOrigin?.path.includes(term)||resource.archiveOrigin?.archive.includes(term))return [{term,source:"path"}];
      if ((resource.keywords || []).some(word => word.includes(term)))
        return [{ term, source: "keyword" }];
      return [];
    });
    return { resource, hits, order };
  }).filter(row => !terms.length || row.hits.length)
    .sort((a, b) => b.hits.length - a.hits.length || a.order - b.order);
}

export function validFilename(filename) {
  return typeof filename === "string" && filename.length <= 200 &&
    filename.trim().length > 0 && !/[\\/\x00-\x1f\x7f]/.test(filename) &&
    filename !== "." && filename !== "..";
}

// Deliberately separate from manual overrides so a future extractor cannot replace them.
export function effectiveKeywords(resource, overrides = []) {
  const words = new Map((resource.automaticKeywords || []).map(w => [w.id, w]));
  for (const edit of overrides) words.set(edit.id, edit);
  const seen = new Set();
  return [...words.values()].filter(word => {
    if (!word.value || seen.has(word.value)) return false;
    seen.add(word.value); return true;
  });
}
