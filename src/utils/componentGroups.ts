import { CircuitComponent, ComponentGroupContainer } from '../types/circuit';
import { computeGroupWorldBounds } from './marqueeSelection';

export const GROUP_CONTAINER_PADDING = 16;
export const GROUP_HEADER_HEIGHT = 24;

function makeGroupId(): string {
  return `grp_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Computes active bound component group containers (>= 2 members sharing a groupId).
 * Each container's position `(x, y)` and dimensions wrap its members dynamically,
 * so dragging the container or any member updates the group's position as one entity.
 */
export function collectComponentGroups(
  components: CircuitComponent[]
): ComponentGroupContainer[] {
  const byGroupId = new Map<string, CircuitComponent[]>();

  for (const comp of components) {
    const gid = typeof comp.groupId === 'string' ? comp.groupId.trim() : '';
    if (!gid) continue;
    let bucket = byGroupId.get(gid);
    if (!bucket) {
      bucket = [];
      byGroupId.set(gid, bucket);
    }
    bucket.push(comp);
  }

  const groups: ComponentGroupContainer[] = [];
  let fallbackIndex = 1;

  for (const [gid, members] of byGroupId.entries()) {
    if (members.length < 2) continue;
    const contentBounds = computeGroupWorldBounds(members);
    if (!contentBounds) continue;
    const explicitName = members
      .map((m) => (typeof m.groupName === 'string' ? m.groupName.trim() : ''))
      .find((n) => n.length > 0);

    const x = contentBounds.minX - GROUP_CONTAINER_PADDING;
    const y = contentBounds.minY - GROUP_CONTAINER_PADDING - GROUP_HEADER_HEIGHT;
    const width = contentBounds.maxX - contentBounds.minX + GROUP_CONTAINER_PADDING * 2;
    const height =
      contentBounds.maxY -
      contentBounds.minY +
      GROUP_CONTAINER_PADDING * 2 +
      GROUP_HEADER_HEIGHT;

    groups.push({
      id: gid,
      name: explicitName ?? `Group ${fallbackIndex}`,
      compIds: members.map((m) => m.id),
      x,
      y,
      width,
      height,
      contentBounds,
    });
    fallbackIndex += 1;
  }

  return groups;
}

/**
 * Returns all member IDs for the active group containing `compId`, or `[compId]` if ungrouped.
 */
export function getGroupMembersForComponent(
  components: CircuitComponent[],
  compId: string
): string[] {
  const target = components.find((c) => c.id === compId);
  if (!target) return [];
  const gid = typeof target.groupId === 'string' ? target.groupId.trim() : '';
  if (!gid) return [compId];
  const members = components.filter((c) => c.groupId === gid).map((c) => c.id);
  return members.length >= 2 ? members : [compId];
}

/**
 * Expands a list of component IDs so any component belonging to an active group
 * pulls in all siblings sharing the same groupId (preserving selection order, deduplicated).
 */
export function expandGroupMemberIds(
  components: CircuitComponent[],
  compIds: string[]
): string[] {
  if (compIds.length === 0) return [];
  const byId = new Map(components.map((c) => [c.id, c]));
  const activeGroupIds = new Set<string>();
  const groupCounts = new Map<string, number>();

  for (const c of components) {
    if (c.groupId) {
      groupCounts.set(c.groupId, (groupCounts.get(c.groupId) ?? 0) + 1);
    }
  }

  for (const id of compIds) {
    const comp = byId.get(id);
    if (comp?.groupId && (groupCounts.get(comp.groupId) ?? 0) >= 2) {
      activeGroupIds.add(comp.groupId);
    }
  }

  const out: string[] = [];
  const seen = new Set<string>();

  for (const id of compIds) {
    if (!seen.has(id) && byId.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }

  if (activeGroupIds.size > 0) {
    for (const c of components) {
      if (c.groupId && activeGroupIds.has(c.groupId) && !seen.has(c.id)) {
        seen.add(c.id);
        out.push(c.id);
      }
    }
  }

  return out;
}

/**
 * Removes orphan group metadata from any groupId left with fewer than 2 members.
 */
export function pruneSingletonGroups(components: CircuitComponent[]): CircuitComponent[] {
  const counts = new Map<string, number>();
  for (const c of components) {
    if (c.groupId) {
      counts.set(c.groupId, (counts.get(c.groupId) ?? 0) + 1);
    }
  }

  let changed = false;
  const next = components.map((c) => {
    if (c.groupId && (counts.get(c.groupId) ?? 0) < 2) {
      changed = true;
      const { groupId: _gid, groupName: _gname, ...rest } = c;
      return rest;
    }
    return c;
  });

  return changed ? next : components;
}

/**
 * True when the provided selection contains at least 2 components that can be
 * bound into a new group (either ungrouped parts or spanning multiple groups).
 */
export function canGroupSelection(
  components: CircuitComponent[],
  compIds: string[]
): boolean {
  const uniqueIds = Array.from(new Set(compIds));
  if (uniqueIds.length < 2) return false;
  const byId = new Map(components.map((c) => [c.id, c]));
  const validComps = uniqueIds
    .map((id) => byId.get(id))
    .filter((c): c is CircuitComponent => Boolean(c));
  if (validComps.length < 2) return false;

  const firstGroup = validComps[0].groupId;
  if (firstGroup && validComps.every((c) => c.groupId === firstGroup)) {
    const totalInGroup = components.filter((c) => c.groupId === firstGroup).length;
    if (totalInGroup === validComps.length) {
      return false;
    }
  }
  return true;
}

/**
 * True when at least one selected component belongs to an active bound group.
 */
export function hasGroupedSelection(
  components: CircuitComponent[],
  compIds: string[]
): boolean {
  if (compIds.length === 0) return false;
  const counts = new Map<string, number>();
  for (const c of components) {
    if (c.groupId) {
      counts.set(c.groupId, (counts.get(c.groupId) ?? 0) + 1);
    }
  }
  const byId = new Map(components.map((c) => [c.id, c]));
  return compIds.some((id) => {
    const gid = byId.get(id)?.groupId;
    return Boolean(gid && (counts.get(gid) ?? 0) >= 2);
  });
}

function nextDefaultGroupName(components: CircuitComponent[]): string {
  const usedNames = new Set<string>();
  const seenGroupIds = new Set<string>();
  for (const c of components) {
    if (c.groupId) seenGroupIds.add(c.groupId);
    if (c.groupName) usedNames.add(c.groupName.trim().toLowerCase());
  }
  let idx = seenGroupIds.size + 1;
  while (usedNames.has(`group ${idx}`)) {
    idx += 1;
  }
  return `Group ${idx}`;
}

/**
 * Binds `>= 2` components into a single movable group container.
 */
export function applyGroupComponents(
  components: CircuitComponent[],
  compIds: string[],
  groupName?: string,
  forcedGroupId?: string
): {
  components: CircuitComponent[];
  groupId: string | null;
  groupName: string | null;
  memberCount: number;
} {
  const targetSet = new Set(compIds);
  const members = components.filter((c) => targetSet.has(c.id));
  if (members.length < 2) {
    return {
      components,
      groupId: null,
      groupName: null,
      memberCount: 0,
    };
  }

  const groupId =
    forcedGroupId && forcedGroupId.trim().length > 0 ? forcedGroupId.trim() : makeGroupId();
  const label =
    groupName && groupName.trim().length > 0
      ? groupName.trim()
      : nextDefaultGroupName(components);

  const grouped = components.map((c) =>
    targetSet.has(c.id)
      ? {
          ...c,
          groupId,
          groupName: label,
        }
      : c
  );

  return {
    components: pruneSingletonGroups(grouped),
    groupId,
    groupName: label,
    memberCount: members.length,
  };
}

/**
 * Dissolves any active component groups touched by `compIds`.
 */
export function applyUngroupComponents(
  components: CircuitComponent[],
  compIds: string[]
): {
  components: CircuitComponent[];
  ungroupedCount: number;
  groupNames: string[];
} {
  if (compIds.length === 0) {
    return { components, ungroupedCount: 0, groupNames: [] };
  }

  const selSet = new Set(compIds);
  const targetGroupIds = new Set<string>();
  const groupNames = new Set<string>();

  for (const c of components) {
    if (selSet.has(c.id) && c.groupId) {
      targetGroupIds.add(c.groupId);
      if (c.groupName) groupNames.add(c.groupName);
    }
  }

  if (targetGroupIds.size === 0) {
    return { components, ungroupedCount: 0, groupNames: [] };
  }

  let ungroupedCount = 0;
  const next = components.map((c) => {
    if (c.groupId && targetGroupIds.has(c.groupId)) {
      ungroupedCount += 1;
      const { groupId: _gid, groupName: _gname, ...rest } = c;
      return rest;
    }
    return c;
  });

  return {
    components: next,
    ungroupedCount,
    groupNames: Array.from(groupNames),
  };
}

/**
 * Updates the display label of a bound group container across all its members.
 */
export function applyRenameComponentGroup(
  components: CircuitComponent[],
  groupId: string,
  nextName: string
): CircuitComponent[] {
  const trimmed = nextName.trim();
  if (!groupId || !trimmed) return components;
  let changed = false;
  const next = components.map((c) => {
    if (c.groupId === groupId && c.groupName !== trimmed) {
      changed = true;
      return { ...c, groupName: trimmed };
    }
    return c;
  });
  return changed ? next : components;
}
