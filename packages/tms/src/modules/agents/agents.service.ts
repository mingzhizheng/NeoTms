import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import { Repository } from 'typeorm';
import { AgentRegistration } from './entities/agent-registration.entity';

export interface PublicAgent {
  id: string;
  warehouseId: string;
  name: string;
  keyPrefix: string;
  isActive: boolean;
  lastConnectedAt: Date | null;
  lastDisconnectedAt: Date | null;
  lastHeartbeatAt: Date | null;
  connectionCount: number;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreatedAgent extends PublicAgent {
  /** Raw agent key; returned only at mint time. */
  key: string;
}

export interface CreateAgentDto {
  warehouseId: string;
  name: string;
  metadata?: Record<string, unknown>;
}

export interface UpdateAgentDto {
  name?: string;
  warehouseId?: string;
  isActive?: boolean;
  metadata?: Record<string, unknown> | null;
}

@Injectable()
export class AgentsService {
  constructor(
    @InjectRepository(AgentRegistration)
    private readonly repo: Repository<AgentRegistration>,
  ) {}

  private static hash(raw: string): string {
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
  }

  private static generateRawKey(): string {
    // Prefix `ntms_agent_` so admins can tell it apart from `ntms_` API keys.
    return `ntms_agent_${crypto.randomBytes(24).toString('base64url')}`;
  }

  private toPublic(e: AgentRegistration): PublicAgent {
    return {
      id: e.id,
      warehouseId: e.warehouseId,
      name: e.name,
      keyPrefix: e.keyPrefix,
      isActive: e.isActive,
      lastConnectedAt: e.lastConnectedAt,
      lastDisconnectedAt: e.lastDisconnectedAt,
      lastHeartbeatAt: e.lastHeartbeatAt,
      connectionCount: e.connectionCount,
      metadata: e.metadata,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
    };
  }

  async create(dto: CreateAgentDto): Promise<CreatedAgent> {
    const raw = AgentsService.generateRawKey();
    const saved = await this.repo.save(
      this.repo.create({
        warehouseId: dto.warehouseId,
        name: dto.name,
        keyPrefix: raw.slice(0, 12),
        keyHash: AgentsService.hash(raw),
        metadata: dto.metadata ?? null,
      }),
    );
    return { ...this.toPublic(saved), key: raw };
  }

  async findAll(): Promise<PublicAgent[]> {
    const rows = await this.repo.find({ order: { createdAt: 'DESC' } });
    return rows.map((r) => this.toPublic(r));
  }

  async findOne(id: string): Promise<PublicAgent> {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException(`Agent ${id} 不存在`);
    return this.toPublic(row);
  }

  async update(id: string, dto: UpdateAgentDto): Promise<PublicAgent> {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException(`Agent ${id} 不存在`);
    if (dto.name !== undefined) row.name = dto.name;
    if (dto.warehouseId !== undefined) row.warehouseId = dto.warehouseId;
    if (dto.isActive !== undefined) row.isActive = dto.isActive;
    if (dto.metadata !== undefined) row.metadata = dto.metadata;
    const saved = await this.repo.save(row);
    return this.toPublic(saved);
  }

  async revoke(id: string): Promise<void> {
    const result = await this.repo.delete({ id });
    if (!result.affected) throw new NotFoundException(`Agent ${id} 不存在`);
  }

  /**
   * Verify a raw agent key presented at WebSocket handshake.
   * Returns the AgentRegistration row when valid and active, null otherwise.
   */
  async verify(raw: string): Promise<AgentRegistration | null> {
    if (!raw || !raw.startsWith('ntms_agent_')) return null;
    const hash = AgentsService.hash(raw);
    const row = await this.repo.findOne({ where: { keyHash: hash } });
    if (!row || !row.isActive) return null;
    return row;
  }

  async markConnected(id: string): Promise<void> {
    const now = new Date();
    await this.repo
      .createQueryBuilder()
      .update(AgentRegistration)
      .set({
        lastConnectedAt: now,
        lastHeartbeatAt: now,
        connectionCount: () => 'connection_count + 1',
      })
      .where('id = :id', { id })
      .execute();
  }

  async markDisconnected(id: string): Promise<void> {
    await this.repo.update(id, { lastDisconnectedAt: new Date() });
  }

  async recordHeartbeat(id: string): Promise<void> {
    await this.repo.update(id, { lastHeartbeatAt: new Date() });
  }
}
