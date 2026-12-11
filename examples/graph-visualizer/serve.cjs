const fs = require('fs')
const http = require('http')
const path = require('path')

const root = __dirname
const port = Number(process.env.PORT) || 8875
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

http
  .createServer((request, response) => {
    let pathname
    try {
      pathname = decodeURIComponent(
        new URL(
          request.url || '/',
          `http://${request.headers.host || '127.0.0.1'}`,
        ).pathname,
      )
    } catch (error) {
      response.writeHead(400)
      response.end('Bad request')
      return
    }

    if (pathname === '/') pathname = '/index.html'
    const file = path.resolve(root, `.${pathname}`)

    if (!file.startsWith(root + path.sep)) {
      response.writeHead(403)
      response.end('Forbidden')
      return
    }

    fs.readFile(file, (error, data) => {
      if (error) {
        response.writeHead(404)
        response.end('Not found')
        return
      }
      response.writeHead(200, {
        'Content-Type':
          contentTypes[path.extname(file)] || 'application/octet-stream',
      })
      response.end(data)
    })
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`Graph visualizer: http://127.0.0.1:${port}`)
  })
