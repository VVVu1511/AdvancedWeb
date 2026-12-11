import { GroupStore } from './groups.mjs';
import { decodeSegment } from './path-segment.mjs';

const problemBase = 'https://ai-travel-planner.example/problems/';

function problem(status, type, detail) {
  return { status, headers: { 'content-type': 'application/problem+json' }, body: { status, type: `${problemBase}${type}`, title: type.replaceAll('-', ' '), detail } };
}

function json(status, body) { return { status, headers: { 'content-type': 'application/json' }, body }; }

export function createGroupApi({ groups = new GroupStore() } = {}) {
  return {
    groups,
    handle({ method, path, userId, body }) {
      if (!userId) return problem(401, 'authentication-required', 'Use a bearer token for a user.');
      // Reading is for members only; anyone else gets 404, so a group id
      // reveals nothing.
      const read = (group) => ({ ...group, isOwner: group.ownerId === userId });
      if (method === 'GET' && path === '/groups') return json(200, { groups: groups.groupsOf(userId).map(read) });
      const one = /^\/groups\/([^/]+)$/.exec(path);
      if (method === 'GET' && one) {
        const groupId = decodeSegment(one[1]);
        const group = groupId ? groups.view(groupId, userId) : null;
        return group ? json(200, read(group)) : problem(404, 'group-not-found', 'The group does not exist or the caller is not a member.');
      }
      if (method === 'POST' && path === '/groups') {
        try { return json(201, groups.create({ ownerId: userId, totalCapVnd: body?.totalCapVnd })); } catch { return problem(422, 'invalid-group', 'totalCapVnd must be a non-negative integer.'); }
      }
      const invite = /^\/groups\/([^/]+)\/invites$/.exec(path);
      if (method === 'POST' && invite) {
        const token = groups.invite(invite[1], userId);
        return token ? json(201, { inviteToken: token }) : problem(403, 'group-owner-required', 'Only the group owner can create an invite link.');
      }
      const join = /^\/group-invites\/([^/]+)\/join$/.exec(path);
      if (method === 'POST' && join) {
        const group = groups.join(join[1], userId);
        return group ? json(200, group) : problem(404, 'invite-not-found', 'The invite link is invalid or expired.');
      }
      const cap = /^\/groups\/([^/]+)\/members\/([^/]+)\/cap$/.exec(path);
      if (method === 'PATCH' && cap) {
        const result = groups.setPersonalCap(cap[1], userId, cap[2], body?.spendingCapVnd);
        if (result.ok) return json(200, result.group);
        if (result.code === 'cap-owner-required') return problem(403, 'cap-owner-required', 'A member may change only their own spending cap.');
        if (result.code === 'invalid-cap') return problem(422, 'invalid-cap', 'spendingCapVnd must be a non-negative integer.');
        return problem(404, 'group-not-found', 'The group does not exist or the caller is not a member.');
      }
      return problem(404, 'not-found', 'No matching endpoint exists.');
    }
  };
}
