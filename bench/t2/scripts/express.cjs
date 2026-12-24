const express = require('express');
const { IncomingMessage, ServerResponse } = require('node:http');

const app = express();
app.use(express.json());
const router = express.Router();
router.get('/users/:id', (request, response) => response.json({ id: request.params.id }));
app.use('/api', router);
app.get('/', (request, response) => response.type('text').send(`hello ${request.query.name}`));
for (const url of ['/?name=ada', '/api/users/7', '/missing']) {
  const request = Object.assign(new IncomingMessage(null), { method: 'GET', url });
  const response = new ServerResponse(request);
  response.end = (body) => console.log(url, response.statusCode, String(body).length);
  app(request, response);
}
