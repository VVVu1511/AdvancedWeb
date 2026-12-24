// Who may see a plan, for the pages beside the planner (reports, traces): the
// same rule as GET /plans/:id. A saved group plan is for the group's members;
// a saved solo plan and every draft are for their owner alone.
export function createPlanAccess({ drafts, sharedPlans, groups }) {
  return Object.freeze({
    // { id, shared, schedule } or null when the user may not see it.
    view(planId, userId) {
      if (typeof planId !== 'string' || !userId) return null;
      const shared = sharedPlans.get(planId);
      if (shared) {
        const allowed = shared.budget?.kind === 'individual' ? shared.ownerId === userId : Boolean(groups.view(shared.groupId, userId));
        return allowed ? { id: planId, shared: true, schedule: shared.schedule } : null;
      }
      const draft = drafts.get(planId);
      return draft?.ownerId === userId ? { id: planId, shared: false, schedule: draft.schedule ?? null } : null;
    }
  });
}
