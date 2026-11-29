from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import socket


class ExclusiveServer(ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class FastLocalHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def end_headers(self):
        # Allow short revalidation cache for static PNGs/SVGs while keeping HTML/JS fresh during dev
        if self.path.split("?")[0].endswith((".png", ".svg", ".json")):
            self.send_header("Cache-Control", "public, max-age=300")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, format, *args):
        # Avoid slow per-request console/DNS blocking on Windows; log only errors
        if args and len(args) >= 2 and str(args[1]).startswith(("4", "5")):
            super().log_message(format, *args)


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    server = ExclusiveServer(("127.0.0.1", 8765), FastLocalHandler)
    print("Star Swimming server (HTTP/1.1 keep-alive) running at http://127.0.0.1:8765", flush=True)
    server.serve_forever()
