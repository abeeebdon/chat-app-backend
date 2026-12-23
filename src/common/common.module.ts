import { Global, Module } from '@nestjs/common';
import { SessionService } from './session/session.service.js';
import { SessionGuard } from './session/session.guard.js';
import { ViewerService } from './session/viewer.service.js';
import { SuperAdminGuard } from './roles/super-admin.guard.js';

@Global()
@Module({
  providers: [SessionService, ViewerService, SessionGuard, SuperAdminGuard],
  exports: [SessionService, ViewerService, SessionGuard, SuperAdminGuard],
})
export class CommonModule {}
