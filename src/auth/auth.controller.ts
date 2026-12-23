import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import { SessionGuard } from '../common/session/session.guard.js';
import { SessionService } from '../common/session/session.service.js';
import {
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyOtpSchema,
  type EmailOnlyInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type VerifyOtpInput,
} from './auth.schemas.js';
import { AuthService } from './auth.service.js';

/**
 * AuthController - Supabase Auth entry points: registration, OTP verification,
 * password reset, login/logout and the current-session check.
 */
@Controller()
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessionService: SessionService,
  ) {}

  /** GET /api/session - resolves the current viewer from the Bearer token or stormme_session cookie, or null. */
  @Get('session')
  async session(@Req() req: Request) {
    const viewer = await this.authService.resolveViewer(req);
    return { viewer };
  }

  /** POST /api/auth/register - signs the user up in Supabase Auth; Supabase emails a 6-digit confirmation code. */
  @Post('auth/register')
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
  ) {
    const result = await this.authService.register(body);

    return result;
  }

  /** POST /api/auth/otp/verify - verifies the signup OTP, syncs the local account and sets the stormme_session cookie. */
  @Post('auth/otp/verify')
  @HttpCode(200)
  async verifyOtp(
    @Body(new ZodValidationPipe(verifyOtpSchema)) body: VerifyOtpInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const viewer = await this.authService.verifyOtp(body);
    this.sessionService.setCookie(res, viewer);
    return { viewer };
  }

  /** POST /api/auth/otp/resend - asks Supabase to re-send the signup confirmation email. */
  @Post('auth/otp/resend')
  @HttpCode(202)
  resendOtp(
    @Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput,
  ) {
    return this.authService.resendOtp(body);
  }

  /** POST /api/auth/forgot-password - asks Supabase to email a password-reset code. */
  @Post('auth/forgot-password')
  @HttpCode(202)
  forgotPassword(
    @Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput,
  ) {
    return this.authService.forgotPassword(body);
  }

  /** POST /api/auth/reset-password - verifies the recovery code and updates the Supabase Auth password. */
  @Post('auth/reset-password')
  @HttpCode(200)
  resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput,
  ) {
    return this.authService.resetPassword(body);
  }

  /** POST /api/auth/login - verifies email/password with Supabase and returns the account + access/refresh tokens. */
  @Post('auth/login')
  @HttpCode(200)
  async login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput) {
    const { data, accessToken, refreshToken } =
      await this.authService.login(body);
    return { message: 'Login succesfully', data, accessToken, refreshToken };
  }

  /** POST /api/auth/logout - clears the stormme_session cookie (requires valid credentials). */
  @Post('auth/logout')
  @HttpCode(204)
  @UseGuards(SessionGuard)
  logout(@Res({ passthrough: true }) res: Response): void {
    this.sessionService.clearCookie(res);
  }
}
