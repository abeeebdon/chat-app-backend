import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CurrentViewer } from '../common/session/current-viewer.decorator.js';
import { SessionGuard } from '../common/session/session.guard.js';
import type { Viewer } from '../common/data/dto.js';
import { ZodValidationPipe } from '../common/validation/zod-validation.pipe.js';
import {
  answerSchema,
  questionSchema,
  type AnswerInput,
  type QuestionInput,
} from './questions.schemas.js';
import { QuestionsService } from './questions.service.js';

/**
 * QuestionsController - questions (posted by room admins) and their threaded answers (posted by room members).
 */
@Controller('rooms/:roomId/channels/:channelId/questions')
@UseGuards(SessionGuard)
export class QuestionsController {
  constructor(private readonly questionsService: QuestionsService) {}

  /** GET /api/rooms/:roomId/channels/:channelId/questions - lists questions with their answer threads. */
  @Get()
  list(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
  ) {
    return this.questionsService.list(viewer, roomId, channelId);
  }

  /** POST /api/rooms/:roomId/channels/:channelId/questions - posts a question (room admin only). */
  @Post()
  create(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
    @Body(new ZodValidationPipe(questionSchema)) body: QuestionInput,
  ) {
    return this.questionsService.createQuestion(
      viewer,
      roomId,
      channelId,
      body,
    );
  }

  /** GET /api/rooms/:roomId/channels/:channelId/questions/:questionId - one question and its answers. */
  @Get(':questionId')
  getOne(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
    @Param('questionId') questionId: string,
  ) {
    return this.questionsService.getOne(viewer, roomId, channelId, questionId);
  }

  /** POST /api/rooms/:roomId/channels/:channelId/questions/:questionId/answers - answers a question (room member). */
  @Post(':questionId/answers')
  createAnswer(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
    @Param('questionId') questionId: string,
    @Body(new ZodValidationPipe(answerSchema)) body: AnswerInput,
  ) {
    return this.questionsService.createAnswer(
      viewer,
      roomId,
      channelId,
      questionId,
      body,
    );
  }

  /** PATCH /api/rooms/:roomId/channels/:channelId/questions/:questionId - edits a question (author or room admin). */
  @Patch(':questionId')
  updateQuestion(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
    @Param('questionId') questionId: string,
    @Body(new ZodValidationPipe(questionSchema)) body: QuestionInput,
  ) {
    return this.questionsService.updateQuestion(
      viewer,
      roomId,
      channelId,
      questionId,
      body,
    );
  }

  /** PATCH /api/rooms/:roomId/channels/:channelId/questions/:questionId/answers/:answerId - edits an answer (answer author only). */
  @Patch(':questionId/answers/:answerId')
  updateAnswer(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
    @Param('questionId') questionId: string,
    @Param('answerId') answerId: string,
    @Body(new ZodValidationPipe(answerSchema)) body: AnswerInput,
  ) {
    return this.questionsService.updateAnswer(
      viewer,
      roomId,
      channelId,
      questionId,
      answerId,
      body,
    );
  }

  /** DELETE /api/rooms/:roomId/channels/:channelId/questions/:questionId - deletes a question and its answers (author or room admin). */
  @Delete(':questionId')
  @HttpCode(204)
  deleteQuestion(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
    @Param('questionId') questionId: string,
  ) {
    return this.questionsService.deleteQuestion(
      viewer,
      roomId,
      channelId,
      questionId,
    );
  }

  /** DELETE /api/rooms/:roomId/channels/:channelId/questions/:questionId/answers/:answerId - deletes an answer (author or room admin). */
  @Delete(':questionId/answers/:answerId')
  @HttpCode(204)
  deleteAnswer(
    @CurrentViewer() viewer: Viewer,
    @Param('roomId') roomId: string,
    @Param('channelId') channelId: string,
    @Param('questionId') questionId: string,
    @Param('answerId') answerId: string,
  ) {
    return this.questionsService.deleteAnswer(
      viewer,
      roomId,
      channelId,
      questionId,
      answerId,
    );
  }
}
