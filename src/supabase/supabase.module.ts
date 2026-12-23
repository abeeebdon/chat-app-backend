import { Global, Module } from '@nestjs/common';
import { SupabaseService } from './supabase.service.js';
import { DataService } from '../common/data/data.service.js';

@Global()
@Module({
  providers: [SupabaseService, DataService],
  exports: [SupabaseService, DataService],
})
export class SupabaseModule {}
