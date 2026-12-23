import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { SupabaseService } from './supabase.service.js';

describe('SupabaseService', () => {
  let service: SupabaseService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SupabaseService,
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) =>
              key === 'SUPABASE_PUBLISHABLE_KEY'
                ? 'test-publishable-key'
                : undefined,
            getOrThrow: (key: string) =>
              key === 'SUPABASE_URL'
                ? 'https://example.supabase.co'
                : 'test-secret-key',
          },
        },
      ],
    }).compile();

    service = module.get<SupabaseService>(SupabaseService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('exposes a Supabase client', () => {
    expect(service.getClient()).toBeDefined();
  });

  it('exposes a publishable-key client for user auth calls', () => {
    expect(service.getAuthClient()).toBeDefined();
  });
});
