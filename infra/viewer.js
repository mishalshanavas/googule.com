import cf from 'cloudfront';

const query = require('querystring');
const previews = /(?:facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|discordbot|whatsapp|telegrambot)/i;
const editShell = /^\/edit\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/;

function decoded(value) {
  return query.unescape(value.replace(/\+/g, ' '));
}

function firstQuery(querystring) {
  for (const key of Object.keys(querystring)) {
    if (decoded(key) !== 'q') continue;
    const field = querystring[key];
    const raw = field.multiValue ? field.multiValue[0].value : field.value;
    const name = decoded(raw).toLowerCase().trim().replace(/\s+/g, ' ');
    return { q: { value: encodeURIComponent(name) } };
  }
  return {};
}

function error(status, message) {
  return {
    statusCode: status,
    headers: {
      'content-type': { value: 'application/json; charset=utf-8' },
      'cache-control': { value: 'no-store' },
      'x-robots-tag': { value: 'noindex, nofollow' },
      'referrer-policy': { value: 'no-referrer' },
    },
    body: { encoding: 'text', data: JSON.stringify({ error: message }) },
  };
}

function handler(event) {
  const request = event.request;
  const path = request.uri;
  const read = request.method === 'GET' || request.method === 'HEAD';
  const headers = request.headers;
  const querystring = request.querystring;
  request.querystring = {};

  if (path.startsWith('/api/')) {
    // Only the search behavior can reach the preview renderer.
    if (path === '/api/preview') return error(404, 'This API route does not exist.');
    headers['x-googule-viewer-ip'] = { value: event.viewer.ip };
    if (read) {
      delete headers['x-amz-content-sha256'];
      if (path === '/api/profile' || path === '/api/photo' || path === '/api/web') request.querystring = firstQuery(querystring);
    } else if (request.method === 'POST' || request.method === 'PUT') {
      const hash = headers['x-amz-content-sha256'];
      if (!hash || hash.multiValue || !/^[0-9a-f]{64}$/.test(hash.value)) {
        return error(400, 'Include the SHA-256 hash of the request body in x-amz-content-sha256.');
      }
    } else {
      return error(405, 'Use GET, POST or PUT for this API.');
    }
    return request;
  }

  if (!read) return error(405, 'Use GET or HEAD for pages.');

  if (path === '/search' || path === '/search/') {
    const agent = headers['user-agent'];
    if (agent && previews.test(agent.value)) {
      cf.selectRequestOriginById('api');
      request.uri = '/api/preview';
      request.querystring = firstQuery(querystring);
    } else {
      request.uri = '/search/index.html';
    }
  } else if (editShell.test(path) || path === '/edit' || path === '/edit/') {
    request.uri = '/edit/index.html';
  } else if (path === '/create' || path === '/create/') {
    request.uri = '/create/index.html';
  } else if (path === '/') {
    request.uri = '/index.html';
  }
  return request;
}
