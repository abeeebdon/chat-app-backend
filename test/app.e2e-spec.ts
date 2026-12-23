import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

describe('stormMe API (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/session returns no viewer without a session cookie', () => {
    return request(app.getHttpServer())
      .get('/api/session')
      .expect(200, { viewer: null });
  });

  it('rejects a malformed register body with 422 and the client message', () => {
    return request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ name: 'Jane', email: 'bad', password: 'short' })
      .expect(422, { error: 'Enter a valid email address.' });
  });

  it('rejects protected endpoints without a session cookie', () => {
    return request(app.getHttpServer())
      .get('/api/rooms')
      .expect(401, { error: 'Please sign in to continue.' });
  });
});
