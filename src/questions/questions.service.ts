import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataService } from '../common/data/data.service.js';
import type { MessageDto, ThreadReplyDto, Viewer } from '../common/data/dto.js';
import { buildMessageDto, buildReplyDto } from '../common/data/mappers.js';
import type {
  AnswerRow,
  ChannelRow,
  QuestionRow,
} from '../common/data/models.js';
import { shortId } from '../common/utils/ids.js';
import { RoomAccessService } from '../rooms/room-access.service.js';
import type { AnswerInput, QuestionInput } from './questions.schemas.js';

function byCreatedAtAsc(
  a: { created_at: string },
  b: { created_at: string },
): number {
  return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
}

@Injectable()
export class QuestionsService {
  constructor(
    private readonly data: DataService,
    private readonly access: RoomAccessService,
  ) {}

  async list(
    viewer: Viewer,
    roomId: string,
    channelId: string,
  ): Promise<MessageDto[]> {
    await this.access.requireView(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);
    return this.channelMessages(channel.id);
  }

  async getOne(
    viewer: Viewer,
    roomId: string,
    channelId: string,
    questionId: string,
  ): Promise<{ question: MessageDto; answers: ThreadReplyDto[] }> {
    await this.access.requireView(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);
    const question = await this.requireQuestion(channel.id, questionId);
    const answers = await this.answersFor(question.id);
    return {
      question: buildMessageDto(question, answers),
      answers: answers.map(buildReplyDto),
    };
  }

  async createQuestion(
    viewer: Viewer,
    roomId: string,
    channelId: string,
    input: QuestionInput,
  ): Promise<{ question: MessageDto }> {
    await this.access.requireAdmin(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);

    const { data, error } = await this.data.client
      .from('questions')
      .insert({
        id: shortId('q'),
        channel_id: channel.id,
        author_id: viewer.email,
        text: input.text,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new ServiceUnavailableException(
        'Unable to post the question right now.',
      );
    }
    return { question: buildMessageDto(data as QuestionRow, []) };
  }

  async createAnswer(
    viewer: Viewer,
    roomId: string,
    channelId: string,
    questionId: string,
    input: AnswerInput,
  ): Promise<{ answer: ThreadReplyDto }> {
    await this.access.requireMember(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);
    await this.requireQuestion(channel.id, questionId);

    const { data, error } = await this.data.client
      .from('answers')
      .insert({
        id: shortId('a'),
        question_id: questionId,
        author_id: viewer.email,
        text: input.text,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new ServiceUnavailableException(
        'Unable to post the answer right now.',
      );
    }
    return { answer: buildReplyDto(data as AnswerRow) };
  }

  async updateQuestion(
    viewer: Viewer,
    roomId: string,
    channelId: string,
    questionId: string,
    input: QuestionInput,
  ): Promise<{ question: MessageDto }> {
    await this.access.requireView(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);
    const question = await this.requireQuestion(channel.id, questionId);
    const isRoomAdmin = await this.access.isAdmin(roomId, viewer.email);
    if (question.author_id !== viewer.email && !isRoomAdmin) {
      throw new ForbiddenException('You can only edit your own questions.');
    }

    const { data, error } = await this.data.client
      .from('questions')
      .update({ text: input.text })
      .eq('id', questionId)
      .select('*')
      .single();
    if (error || !data) {
      throw new ServiceUnavailableException(
        'Unable to update the question right now.',
      );
    }
    return {
      question: buildMessageDto(
        data as QuestionRow,
        await this.answersFor(questionId),
      ),
    };
  }

  async updateAnswer(
    viewer: Viewer,
    roomId: string,
    channelId: string,
    questionId: string,
    answerId: string,
    input: AnswerInput,
  ): Promise<{ answer: ThreadReplyDto }> {
    await this.access.requireView(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);
    await this.requireQuestion(channel.id, questionId);
    const answer = await this.requireAnswer(questionId, answerId);
    if (answer.author_id !== viewer.email) {
      throw new ForbiddenException('You can only edit your own answers.');
    }

    const { data, error } = await this.data.client
      .from('answers')
      .update({ text: input.text })
      .eq('id', answerId)
      .select('*')
      .single();
    if (error || !data) {
      throw new ServiceUnavailableException(
        'Unable to update the answer right now.',
      );
    }
    return { answer: buildReplyDto(data as AnswerRow) };
  }

  async deleteQuestion(
    viewer: Viewer,
    roomId: string,
    channelId: string,
    questionId: string,
  ): Promise<void> {
    await this.access.requireView(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);
    const question = await this.requireQuestion(channel.id, questionId);
    const isRoomAdmin = await this.access.isAdmin(roomId, viewer.email);
    if (question.author_id !== viewer.email && !isRoomAdmin) {
      throw new ForbiddenException('You can only delete your own questions.');
    }

    const { error } = await this.data.client
      .from('questions')
      .delete()
      .eq('id', questionId);
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to delete the question right now.',
      );
    }
  }

  async deleteAnswer(
    viewer: Viewer,
    roomId: string,
    channelId: string,
    questionId: string,
    answerId: string,
  ): Promise<void> {
    await this.access.requireView(roomId, viewer);
    const channel = await this.requireChannel(roomId, channelId);
    await this.requireQuestion(channel.id, questionId);
    const answer = await this.requireAnswer(questionId, answerId);
    const isRoomAdmin = await this.access.isAdmin(roomId, viewer.email);
    if (answer.author_id !== viewer.email && !isRoomAdmin) {
      throw new ForbiddenException('You can only delete your own answers.');
    }

    const { error } = await this.data.client
      .from('answers')
      .delete()
      .eq('id', answerId);
    if (error) {
      throw new ServiceUnavailableException(
        'Unable to delete the answer right now.',
      );
    }
  }

  private async channelMessages(channelId: string): Promise<MessageDto[]> {
    const questions = await this.data.getQuestions({ channelId });
    const questionIds = questions.map((question) => question.id);
    const answers = questionIds.length
      ? await this.data.getAnswers({ questionIds })
      : [];

    return [...questions].sort(byCreatedAtAsc).map((question) =>
      buildMessageDto(
        question,
        answers.filter((answer) => answer.question_id === question.id),
      ),
    );
  }

  private async answersFor(questionId: string): Promise<AnswerRow[]> {
    const answers = await this.data.getAnswers({ questionId });
    return [...answers].sort(byCreatedAtAsc);
  }

  private async requireChannel(
    roomId: string,
    channelId: string,
  ): Promise<ChannelRow> {
    const channel = await this.data.getChannel(roomId, channelId);
    if (!channel) throw new NotFoundException('Channel not found.');
    return channel;
  }

  private async requireQuestion(
    channelId: string,
    questionId: string,
  ): Promise<QuestionRow> {
    const question = await this.data.getQuestion(questionId);
    if (!question || question.channel_id !== channelId) {
      throw new NotFoundException('Question not found.');
    }
    return question;
  }

  private async requireAnswer(
    questionId: string,
    answerId: string,
  ): Promise<AnswerRow> {
    const answer = await this.data.getAnswer(answerId);
    if (!answer || answer.question_id !== questionId) {
      throw new NotFoundException('Answer not found.');
    }
    return answer;
  }
}
