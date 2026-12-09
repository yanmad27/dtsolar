import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

export const loginToken = async (app: INestApplication, org: string, email: string): Promise<string> => {
  const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ organizationCode: org, email, password: 'demo123' }).expect(200);
  return res.body.accessToken as string;
};
export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
