import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { ChannelsModule } from './channels/channels.module.js';
import { CommonModule } from './common/common.module.js';
import { QuestionsModule } from './questions/questions.module.js';
import { RoomsModule } from './rooms/rooms.module.js';
import { SupabaseModule } from './supabase/supabase.module.js';
import { WorkspaceModule } from './workspace/workspace.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    SupabaseModule,
    CommonModule,
    AuthModule,
    WorkspaceModule,
    RoomsModule,
    ChannelsModule,
    QuestionsModule,
    AdminModule,
  ],
})
export class AppModule {}
