import { AgentsService } from './agents.service';
import { AgentRegistration } from './entities/agent-registration.entity';
import type { Repository } from 'typeorm';

function makeRepo() {
  const storage: AgentRegistration[] = [];
  let seq = 0;
  const repo = {
    create: jest.fn((dto: Partial<AgentRegistration>) => {
      const row: AgentRegistration = {
        isActive: true,
        lastConnectedAt: null,
        lastDisconnectedAt: null,
        lastHeartbeatAt: null,
        connectionCount: 0,
        metadata: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...dto,
      } as AgentRegistration;
      return row;
    }),
    save: jest.fn(async (entity: AgentRegistration) => {
      if (!entity.id) entity.id = `id-${++seq}`;
      const idx = storage.findIndex((x) => x.id === entity.id);
      if (idx >= 0) storage[idx] = entity;
      else storage.push(entity);
      return entity;
    }),
    find: jest.fn(async () => [...storage]),
    findOne: jest.fn(async ({ where }: { where: Partial<AgentRegistration> }) =>
      storage.find((x) =>
        Object.entries(where).every(
          ([k, v]) => (x as unknown as Record<string, unknown>)[k] === v,
        ),
      ) ?? null,
    ),
    update: jest.fn(async (id: string, patch: Partial<AgentRegistration>) => {
      const row = storage.find((x) => x.id === id);
      if (row) Object.assign(row, patch);
      return { affected: row ? 1 : 0 };
    }),
    delete: jest.fn(async ({ id }: { id: string }) => {
      const idx = storage.findIndex((x) => x.id === id);
      if (idx < 0) return { affected: 0 };
      storage.splice(idx, 1);
      return { affected: 1 };
    }),
    createQueryBuilder: jest.fn(() => {
      let patch: Record<string, unknown> = {};
      let id = '';
      const qb = {
        update: () => qb,
        set: (p: Record<string, unknown>) => {
          patch = p;
          return qb;
        },
        where: (_cond: string, p: Record<string, unknown>) => {
          id = p.id as string;
          return qb;
        },
        execute: async () => {
          const row = storage.find((x) => x.id === id);
          if (row) {
            for (const [k, v] of Object.entries(patch)) {
              if (typeof v === 'function') {
                if (k === 'connectionCount') row.connectionCount += 1;
              } else {
                (row as unknown as Record<string, unknown>)[k] = v;
              }
            }
          }
          return { affected: row ? 1 : 0 };
        },
      };
      return qb;
    }),
  };
  return { repo: repo as unknown as Repository<AgentRegistration>, storage };
}

describe('AgentsService', () => {
  it('create returns a raw key prefixed ntms_agent_ and stores only its hash', async () => {
    const { repo, storage } = makeRepo();
    const svc = new AgentsService(repo);
    const created = await svc.create({ warehouseId: 'wh-1', name: 'Dock A' });
    expect(created.key).toMatch(/^ntms_agent_/);
    expect(storage[0].keyHash).toHaveLength(64);
    expect(storage[0].keyHash).not.toEqual(created.key);
    expect(created.keyPrefix).toBe(created.key.slice(0, 12));
  });

  it('verify accepts a freshly-minted key', async () => {
    const { repo } = makeRepo();
    const svc = new AgentsService(repo);
    const { key } = await svc.create({ warehouseId: 'wh-1', name: 'A' });
    const agent = await svc.verify(key);
    expect(agent).not.toBeNull();
    expect(agent!.warehouseId).toBe('wh-1');
  });

  it('verify rejects non-agent prefix', async () => {
    const { repo } = makeRepo();
    const svc = new AgentsService(repo);
    // This is an api-key-style prefix, not an agent prefix
    expect(await svc.verify('ntms_something_else')).toBeNull();
  });

  it('verify rejects inactive agent', async () => {
    const { repo } = makeRepo();
    const svc = new AgentsService(repo);
    const { key, id } = await svc.create({ warehouseId: 'wh-1', name: 'A' });
    await svc.update(id, { isActive: false });
    expect(await svc.verify(key)).toBeNull();
  });

  it('markConnected increments counter and records timestamps', async () => {
    const { repo, storage } = makeRepo();
    const svc = new AgentsService(repo);
    const { id } = await svc.create({ warehouseId: 'wh-1', name: 'A' });
    await svc.markConnected(id);
    await svc.markConnected(id);
    expect(storage[0].connectionCount).toBe(2);
    expect(storage[0].lastConnectedAt).toBeInstanceOf(Date);
    expect(storage[0].lastHeartbeatAt).toBeInstanceOf(Date);
  });

  it('revoke deletes the row', async () => {
    const { repo, storage } = makeRepo();
    const svc = new AgentsService(repo);
    const { id } = await svc.create({ warehouseId: 'wh-1', name: 'A' });
    await svc.revoke(id);
    expect(storage).toHaveLength(0);
    await expect(svc.revoke(id)).rejects.toThrow(/不存在/);
  });
});
