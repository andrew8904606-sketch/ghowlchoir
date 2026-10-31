// A compact task-local plan, not another model call or a persisted transcript.
export function documentAgentPlan(inspection) {
  const pending = inspection.sections.filter(s => s.characters > 0 && !s.fullyRead);
  const warnings = inspection.quality.warnings || [];
  const attempts=inspection.repairAttempts || [];
  const layoutAttempts=attempts.filter(a=>a.mode==="layout");
  const coveredPages=new Set(layoutAttempts.flatMap(a=>a.pages));
  const exhausted=layoutAttempts.some(a=>!a.pages.length) ||
    (inspection.totalPages > 0 && coveredPages.size >= inspection.totalPages);
  const repairAvailable = inspection.format === "pdf" && inspection.reparses < inspection.maxReparses && !exhausted;
  return {
    phase: pending.length ? "read" : "review-and-finish",
    coverage: { total: inspection.sections.length, read: inspection.sections.filter(s => s.fullyRead).length },
    // Keep context bounded even for documents with many blocks.
    next: pending.slice(0,8).map(s => ({ section:s.id, kind:s.kind || "text", characters:s.characters })),
    remainingSections: pending.length,
    repairAttempts: attempts,
    repairAvailable,
    warnings: warnings.slice(0,16),
    repair: repairAvailable ? "仅针对疑似阅读顺序错误的PDF选择不同模式或页范围；空白页不一定缺失，重排不能恢复扫描文字。" : "当前无不同解析策略；记录无法确认的问题，不重复相同解析。",
    finish: "覆盖只证明内容已返回，不证明理解正确。检查事实依据、冲突及重要名称是否遗漏；不确定的信息保留为阅读问题。",
  };
}

export function unresolvedReadingIssues(inspection) {
  const issues=[];
  if(inspection.quality.emptySections?.length) issues.push(`解析有${inspection.quality.emptySections.length}个空白片段，可能是原件空白或未提取到文字，无法确认内容完整性。`);
  if(inspection.quality.replacementCharacters) issues.push(`解析仍有${inspection.quality.replacementCharacters}个替换字符，部分文字可能无法准确识别。`);
  return issues;
}
