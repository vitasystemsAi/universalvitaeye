import { describe, expect, it } from 'vitest';
import { groupSightings, type Sighting } from './faceGroups';

const at = (id: string, minute: number, reviewStatus: Sighting['reviewStatus'] = 'NEW'): Sighting => ({ id, cameraId: 'c', at: new Date(minute * 60_000), reviewStatus });
const same = (...ids: string[]) => new Map(ids.map((id) => [id, 'k1']));

describe('groupSightings', () => {
  it('puts one person in one group, latest first, whatever order they arrive in', () => {
    const groups = groupSightings([at('a', 1), at('x', 2), at('b', 3)], same('a', 'b'));
    expect(groups.map((g) => g.sightings.map((s) => s.id))).toEqual([['b', 'a'], ['x']]);
  });

  it('never joins sightings without a key', () => {
    expect(groupSightings([at('a', 1), at('b', 2)], new Map())).toHaveLength(2);
  });

  it('settles earlier sightings when the latest one is resolved', () => {
    expect(groupSightings([at('a', 1), at('b', 2, 'RESOLVED')], same('a', 'b'))[0].state).toBe('resolved');
  });

  it('needs attention again when seen after it was resolved', () => {
    const [group] = groupSightings([at('a', 1, 'RESOLVED'), at('b', 2)], same('a', 'b'));
    expect(group.state).toBe('waiting');
    expect(group.sightings).toHaveLength(2);
  });

  it('is being checked when any open sighting is, but not because of one settled before', () => {
    expect(groupSightings([at('a', 1, 'INVESTIGATING'), at('b', 2)], same('a', 'b'))[0].state).toBe('checking');
    expect(groupSightings([at('a', 1, 'ACKNOWLEDGED'), at('b', 2, 'RESOLVED'), at('c', 3)], same('a', 'b', 'c'))[0].state).toBe('waiting');
  });
});
