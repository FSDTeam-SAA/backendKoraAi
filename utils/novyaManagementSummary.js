export function usagePercent(metrics = []) {
  const measured = metrics.filter(m => Number(m.included) > 0);
  return measured.length ? Math.round(measured.reduce((sum,m) => sum + Number(m.used || 0) / Number(m.included) * 100,0) / measured.length) : null;
}

export function portfolioSummary(organizations = []) {
  const evaluated = organizations.filter(o => o.health?.computedAt);
  return {
    total: organizations.length,
    active: organizations.filter(o => o.status === "active").length,
    onboarding: organizations.filter(o => o.status === "onboarding").length,
    suspended: organizations.filter(o => o.status === "suspended").length,
    healthy: evaluated.filter(o => o.health.level === "healthy").length,
    atRisk: evaluated.filter(o => ["watch","at_risk","critical"].includes(o.health.level)).length,
    critical: evaluated.filter(o => o.health.level === "critical").length,
    evaluated: evaluated.length,
    averageHealth: evaluated.length ? Math.round(evaluated.reduce((s,o) => s+Number(o.health.score || 0),0)/evaluated.length) : null,
    mrr: organizations.filter(o => ["active","trial"].includes(o.status)).reduce((s,o) => s+Number(o.mrr||0),0),
  };
}
