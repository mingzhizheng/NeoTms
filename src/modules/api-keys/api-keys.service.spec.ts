import { ApiKeysService } from './api-keys.service';
import { ApiKey } from './entities/api-key.entity';
import type { Repository } from 'typeorm';

function makeRepoMock() {
  const storage: ApiKey[] = [];
  const repo = {
    create: jest.fn((dto: Partial<ApiKey>) => ({
      isActive: true,
      scopes: [],
      lastUsedAt: null,
      expiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...dto,
    } as ApiKey)),
    save: jest.fn(async (entity: ApiKey | ApiKey[]) => {
      const arr = Array.isArray(entity) ? entity : [entity];
      arr.forEach((e) => {
        const existingIdx = storage.findIndex((x) => x.id === e.id);
        const withId: ApiKey = { ...e, id: e.id ?? `id-${storage.length + 1}` };
        if (existingIdx >= 0) storage[existingIdx] = withId;
        else storage.push(withId);
      });
      return Array.isArray(entity) ? storage : storage[storage.length - 1];
    }),
    find: jest.fn(async () => [...storage]),
    findOne: jest.fn(async ({ where }: { where: Partial<ApiKey> }) =>
      storage.find((x) => Object.entries(where).every(([k, v]) => (x as unknown as Record<string, unknown>)[k] === v)) ?? null,
    ),
    update: jest.fn(async (id: string, patch: Partial<ApiKey>) => {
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
  };
  return { repo: repo as unknown as Repository<ApiKey>, storage };
}

describe('ApiKeysService', () => {
  it('create returns a raw key beginning with ntms_ and stores only its hash', async () => {
    const { repo, storage } = makeRepoMock();
    const svc = new ApiKeysService(repo);
    const created = await svc.create({ name: 'wms-prod', scopes: ['rates:read'] });

    expect(created.key).toMatch(/^ntms_/);
    expect(created.keyPrefix.length).toBeLessThanOrEqual(12);
    expect(storage[0].keyHash).not.toEqual(created.key);
    expect(storage[0].keyHash.length).toBe(64); // sha256 hex
    expect(created.scopes).toEqual(['rates:read']);
  });

  it('verify returns null for unknown key, matches by hash for known key', async () => {
    const { repo } = makeRepoMock();
    const svc = new ApiKeysService(repo);
    const { key } = await svc.create({ name: 'k' });
    expect(await svc.verify('ntms_wrong')).toBeNull();
    expect(await svc.verify(key)).not.toBeNull();
  });

  it('verify rejects keys not starting with ntms_ without any DB lookup', async () => {
    const { repo } = makeRepoMock();
    const findOne = repo.findOne as jest.Mock;
    const svc = new ApiKeysService(repo);
    expect(await svc.verify('random-garbage')).toBeNull();
    expect(findOne).not.toHaveBeenCalled();
  });

  it('verify rejects inactive keys', async () => {
    const { repo } = makeRepoMock();
    const svc = new ApiKeysService(repo);
    const { key, id } = await svc.create({ name: 'k' });
    await svc.update(id, { isActive: false });
    expect(await svc.verify(key)).toBeNull();
  });

  it('verify rejects expired keys', async () => {
    const { repo } = makeRepoMock();
    const svc = new ApiKeysService(repo);
    const past = new Date(Date.now() - 1000);
    const { key } = await svc.create({ name: 'k', expiresAt: past });
    expect(await svc.verify(key)).toBeNull();
  });

  it('revoke deletes the row', async () => {
    const { repo, storage } = makeRepoMock();
    const svc = new ApiKeysService(repo);
    const { id } = await svc.create({ name: 'k' });
    await svc.revoke(id);
    expect(storage).toHaveLength(0);
  });

  it('revoke throws NotFoundException for unknown id', async () => {
    const { repo } = makeRepoMock();
    const svc = new ApiKeysService(repo);
    await expect(svc.revoke('no-such-id')).rejects.toThrow(/不存在/);
  });
});
