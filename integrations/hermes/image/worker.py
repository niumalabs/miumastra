"""One assignment per Hermes process. The host owns the model and all credentials."""
import json
import os
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

# Reserve stdout for the two-line protocol, including when libraries write to fd 1.
wire = os.fdopen(os.dup(1), "w", encoding="utf8")
os.dup2(2, 1)


def emit(**event):
    print(json.dumps(event, ensure_ascii=False), file=wire, flush=True)


def receive():
    return json.loads(sys.stdin.buffer.readline(131072))


class Turn(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        size = int(self.headers.get("Content-Length", "0"))
        if self.path != "/v1/chat/completions" or self.server.used or not 0 < size < 262144:
            self.send_error(403)
            return
        request = json.loads(self.rfile.read(size))
        self.server.used = True
        messages = request["messages"]
        # Hermes appends runtime/profile metadata to its system message. Never forward
        # those details, tool definitions, previous turns or extra context to the model.
        if (len(messages) != 2 or messages[0]["role"] != "system"
                or self.server.guidance not in messages[0]["content"]
                or messages[1]["role"] != "user" or messages[1]["content"] != self.server.task):
            self.send_error(400)
            return
        emit(event="turn", role=os.environ["NIUMA_ROLE"], messages=[
            {"role": "system", "content": self.server.guidance},
            {"role": "user", "content": messages[1]["content"]}])
        response = receive()
        reply = {"role": "assistant", "content": response["text"]}
        base = {"id": "niuma", "created": 1, "model": "niuma"}
        if request.get("stream"):
            def chunk(delta, finish):
                item = {"index": 0, "delta": delta, "finish_reason": finish}
                return "data: " + json.dumps(dict(base, object="chat.completion.chunk", choices=[item])) + "\n\n"
            body = (chunk(reply, None) + chunk({}, "stop") + "data: [DONE]\n\n").encode()
            content_type = "text/event-stream"
        else:
            choice = {"index": 0, "message": reply, "finish_reason": "stop"}
            body = json.dumps(dict(base, object="chat.completion", choices=[choice])).encode()
            content_type = "application/json"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def handle():
    job = receive()
    if job["role"] != os.environ["NIUMA_ROLE"]:
        raise ValueError("Wrong worker")
    # Keep Hermes histories, telemetry, scratch files and context specific to this assignment.
    with tempfile.TemporaryDirectory(dir="/tmp") as home:
        os.environ.update(HOME=home, HERMES_HOME=home, XDG_CACHE_HOME=home,
                          HERMES_TELEMETRY="off", NO_PROXY="127.0.0.1")
        os.chdir(home)
        from run_agent import AIAgent
        with HTTPServer(("127.0.0.1", 0), Turn) as server:
            server.used = False
            server.guidance, server.task = job["system"], job["content"]
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                agent = AIAgent(model="niuma", provider="custom", api_mode="chat_completions",
                                base_url=f"http://127.0.0.1:{server.server_port}/v1",
                                api_key="local-stdio", max_iterations=1, quiet_mode=True,
                                enabled_toolsets=[], skip_memory=True, skip_context_files=True, skip_background_review=True,
                                save_trajectories=False)
                result = agent.run_conversation(user_message=job["content"], system_message=job["system"])
                if not server.used or result.get("failed") or not result.get("final_response"):
                    raise RuntimeError("Hermes returned no answer")
                emit(event="result", text=result["final_response"])
            finally:
                server.shutdown()


if __name__ == "__main__":
    handle()
