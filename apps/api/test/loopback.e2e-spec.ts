import http from 'node:http';
import request from 'supertest';

// Guards the #112 fix (see test/env.ts): a server started with listen(0) is bound to 127.0.0.1 only, so a stranger's loopback
// listener can never shadow it, and supertest still gets a synchronous address.
describe('test servers bind to loopback', () => {
  it('listen(0) binds 127.0.0.1 and supertest reaches this server, not a stranger on the same port', async () => {
    const server = http.createServer((_q, r) => r.end('ours'));
    const url = request(server).get('/'); // supertest calls server.listen(0) and reads address() synchronously
    expect(server.address()).toMatchObject({ address: '127.0.0.1', family: 'IPv4' });
    const res = await url;
    expect(res.text).toBe('ours');
    await new Promise((r) => server.close(r));
  });
});
