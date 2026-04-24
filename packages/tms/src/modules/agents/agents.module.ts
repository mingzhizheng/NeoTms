import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../common/auth/auth.module';
import { AgentConnectionRegistry } from './agent-connection-registry';
import { AgentDispatcher } from './agent-dispatcher.service';
import { AgentWsGateway } from './agent-ws.gateway';
import { AgentsController } from './agents.controller';
import { AgentsService } from './agents.service';
import { AgentRegistration } from './entities/agent-registration.entity';

@Module({
  imports: [TypeOrmModule.forFeature([AgentRegistration]), AuthModule],
  controllers: [AgentsController],
  providers: [AgentsService, AgentConnectionRegistry, AgentDispatcher, AgentWsGateway],
  exports: [AgentsService, AgentDispatcher, AgentConnectionRegistry],
})
export class AgentsModule {}
