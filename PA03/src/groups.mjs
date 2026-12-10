import { randomUUID } from 'node:crypto';

function validAmount(amount) { return Number.isInteger(amount) && amount >= 0; }

export class GroupStore {
  #groups = new Map();
  #links = new Map();
  #storage;

  constructor({ storage } = {}) {
    this.#storage = storage;
    const snapshot = storage?.get('state');
    if (!snapshot) return;
    if (!Array.isArray(snapshot.groups) || !Array.isArray(snapshot.links)) throw new Error('Stored group state is invalid.');
    for (const group of snapshot.groups) {
      if (!group || typeof group.id !== 'string' || !Array.isArray(group.members)) throw new Error('Stored group state is invalid.');
      this.#groups.set(group.id, {
        id: group.id,
        ownerId: group.ownerId,
        totalCapVnd: group.totalCapVnd,
        members: new Map(group.members.map((member) => [member.userId, { ...member }]))
      });
    }
    this.#links = new Map(snapshot.links);
  }

  create({ ownerId, totalCapVnd, inviteToken = randomUUID() }) {
    if (typeof ownerId !== 'string' || !ownerId || !validAmount(totalCapVnd)) throw new TypeError('A group owner and non-negative total cap are required.');
    const id = randomUUID();
    this.#groups.set(id, { id, ownerId, totalCapVnd, members: new Map([[ownerId, { userId: ownerId, spendingCapVnd: totalCapVnd }]]) });
    this.#links.set(inviteToken, id);
    this.#persist();
    return { id, inviteToken };
  }

  invite(groupId, actorId) {
    const group = this.#groups.get(groupId);
    if (!group || group.ownerId !== actorId) return null;
    const token = randomUUID();
    this.#links.set(token, groupId);
    this.#persist();
    return token;
  }

  join(inviteToken, userId) {
    const group = this.#groups.get(this.#links.get(inviteToken));
    if (!group || typeof userId !== 'string' || !userId) return null;
    if (!group.members.has(userId)) {
      group.members.set(userId, { userId, spendingCapVnd: group.totalCapVnd });
      this.#persist();
    }
    return this.view(group.id, userId);
  }

  setPersonalCap(groupId, actorId, targetUserId, spendingCapVnd) {
    const group = this.#groups.get(groupId);
    if (!group || !group.members.has(actorId)) return { ok: false, code: 'group-not-found-or-not-member' };
    if (actorId !== targetUserId) return { ok: false, code: 'cap-owner-required' };
    if (!validAmount(spendingCapVnd)) return { ok: false, code: 'invalid-cap' };
    group.members.get(actorId).spendingCapVnd = spendingCapVnd;
    this.#persist();
    return { ok: true, group: this.view(groupId, actorId) };
  }

  view(groupId, actorId) {
    const group = this.#groups.get(groupId);
    if (!group || !group.members.has(actorId)) return null;
    return { id: group.id, ownerId: group.ownerId, totalCapVnd: group.totalCapVnd, members: [...group.members.values()].map((member) => ({ ...member })) };
  }

  findOwned(ownerId) {
    const group = [...this.#groups.values()].find((candidate) => candidate.ownerId === ownerId);
    return group ? this.view(group.id, ownerId) : null;
  }

  #persist() {
    if (!this.#storage) return;
    this.#storage.set('state', {
      groups: [...this.#groups.values()].map((group) => ({
        id: group.id,
        ownerId: group.ownerId,
        totalCapVnd: group.totalCapVnd,
        members: [...group.members.values()].map((member) => ({ ...member }))
      })),
      links: [...this.#links]
    });
  }
}
