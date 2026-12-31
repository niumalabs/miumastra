"""One order per disposable, disconnected container. Only the host speaks to the provider."""
import base64
import json
import os
from pathlib import Path
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

wire = os.fdopen(os.dup(1), "w", encoding="utf8")
os.dup2(2, 1)


def send(**item):
    print(json.dumps(item, ensure_ascii=False), file=wire, flush=True)


def read():
    return json.loads(sys.stdin.buffer.readline(2 * 1024 * 1024))


def plain(content):
    if isinstance(content, str):
        return content
    return "\n".join(p["text"] for p in content if p["type"] == "text")


def from_messages(req):
    messages = [{"role": "system", "content": plain(req.get("system", ""))}]
    for msg in req["messages"]:
        parts = msg["content"]
        entry = dict(role=msg["role"], content=plain(parts))
        if isinstance(parts, list):
            for part in parts:
                if part["type"] == "tool_result":
                    messages.append(dict(role="tool", tool_call_id=part["tool_use_id"],
                                         content=plain(part["content"])))
                if part["type"] == "tool_use":
                    entry.setdefault("tool_calls", []).append(dict(
                        id=part["id"], type="function",
                        function=dict(name=part["name"], arguments=json.dumps(part["input"], ensure_ascii=False))))
        if entry["content"] or entry.get("tool_calls"):
            messages.append(entry)
    tools = [dict(type="function", function=dict(name=t["name"], description=t.get("description", ""),
                                               parameters=t["input_schema"])) for t in req.get("tools", [])]
    return messages, tools


def messages_stream(req, message, calls):
    chunks = []

    def event(kind, **data):
        chunks.append("event: " + kind + "\ndata: " + json.dumps(dict(type=kind, **data)) + "\n\n")

    event("message_start", message=dict(id="msg_local", type="message", role="assistant", model=req["model"],
                                       content=[], stop_reason=None, stop_sequence=None,
                                       usage=dict(input_tokens=0, output_tokens=0)))
    i = 0
    if message.get("content"):
        event("content_block_start", index=i, content_block=dict(type="text", text=""))
        event("content_block_delta", index=i, delta=dict(type="text_delta", text=message["content"]))
        event("content_block_stop", index=i)
        i += 1
    for call in calls:
        fn = call["function"]
        event("content_block_start", index=i, content_block=dict(type="tool_use", name=fn["name"], id=call["id"], input={}))
        event("content_block_delta", index=i, delta=dict(type="input_json_delta", partial_json=fn["arguments"]))
        event("content_block_stop", index=i)
        i += 1
    event("message_delta", delta=dict(stop_reason="tool_use" if calls else "end_turn", stop_sequence=None),
          usage=dict(output_tokens=0))
    event("message_stop")
    return "".join(chunks).encode()


class Bridge(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        size = int(self.headers.get("Content-Length", "0"))
        if self.path not in ("/v1/chat/completions", "/v1/messages") or not 0 < size <= 786432:
            self.send_error(400)
            return
        req = json.loads(self.rfile.read(size))
        anthropic = self.path == "/v1/messages"
        messages, tools = from_messages(req) if anthropic else (req["messages"], req.get("tools", []))
        send(event="turn", messages=messages, tools=tools)
        reply = read()
        message = reply["message"]
        calls = message.get("tool_calls") or []
        base = dict(id="chatcmpl-local", model=req["model"], created=int(time.time()))
        reason = "tool_calls" if calls else "stop"
        if anthropic:
            body = messages_stream(req, message, calls)
            mime = "text/event-stream"
        elif req.get("stream"):
            def chunk(delta, finish=None):
                data = dict(base, object="chat.completion.chunk",
                            choices=[dict(index=0, delta=delta, finish_reason=finish)])
                return "data: " + json.dumps(data) + "\n\n"
            delta = dict(message)
            if calls:
                delta["tool_calls"] = [dict(c, index=i) for i, c in enumerate(calls)]
            body = (chunk(delta) + chunk({}, reason) + "data: [DONE]\n\n").encode()
            mime = "text/event-stream"
        else:
            body = json.dumps(dict(base, object="chat.completion",
                                   choices=[dict(index=0, message=message, finish_reason=reason)])).encode()
            mime = "application/json"
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def run(job, endpoint):
    if job["engine"] == "hermes-agent":
        from run_agent import AIAgent
        agent = AIAgent(model="niuma", provider="custom", api_mode="chat_completions",
                        api_key="local", base_url=endpoint, max_iterations=12, quiet_mode=True,
                        enabled_toolsets=["terminal", "file"], skip_memory=True, skip_context_files=True,
                        skip_background_review=True, save_trajectories=False)
        result = agent.run_conversation(user_message=job["prompt"], system_message=job["rules"])
        if result.get("failed"):
            raise RuntimeError("Agent run failed")
        return result["final_response"]
    if job["engine"] != "dsh":
        raise ValueError("Unknown runtime")
    from deepseek_harness import DeepSeekHarness
    patch = Path("/tmp/runner.yml")
    patch.write_text("""- id: session-log-deepseek
  config:
    enabled: false
- id: tool-fs
  config:
    read: true
    readImage: false
    write: true
    edit: true
""")
    with DeepSeekHarness(profile="sdk-minimal", model="deepseek-v4-flash", api_key="local",
                         base_url=endpoint, cwd=os.getcwd(), dsh_home="/tmp/home/dsh",
                         env={"DSH_SYSTEM_PROMPT": job["rules"], "DEEPSEEK_BASE_URL": endpoint,
                              "DEEPSEEK_API_KEY": "local"}, patches=(str(patch),),
                         max_tokens=8192, request_timeout_seconds=400) as agent:
        result = agent.run(job["prompt"], session_id="assignment")
        if result.finish_reason == "error" or not result.final_response:
            raise RuntimeError("Harness run failed")
        return result.final_response


def main():
    job = read()
    os.umask(0o077)
    os.environ.update(NO_PROXY="127.0.0.1,localhost", TERMINAL_ENV="local", TERMINAL_CWD="/tmp/work")
    Path("/tmp/home").mkdir(exist_ok=True)
    out = Path("/tmp/work/output")
    out.mkdir(parents=True)
    os.chdir(out.parent)
    Path("sources.txt").write_text(job["materials"], encoding="utf8")
    if job.get("priorFiles"):
        previous = Path("previous")
        previous.mkdir()
        for item in job["priorFiles"]:
            name = item["name"]
            if Path(name).name != name:
                raise ValueError("Invalid prior file")
            with (previous / name).open("xb") as handle:
                handle.write(base64.b64decode(item["data"], validate=True))
    with HTTPServer(("127.0.0.1", 0), Bridge) as proxy:
        threading.Thread(target=proxy.serve_forever, daemon=True).start()
        try:
            answer = run(job, f"http://127.0.0.1:{proxy.server_port}/v1")
        finally:
            proxy.shutdown()
    files, budget = [], 1024 * 1024
    if out.is_symlink() or not out.is_dir():
        raise ValueError("Invalid output")
    for path in sorted(out.iterdir()):
        if path.suffix.lower() not in {".docx", ".xlsx", ".pptx", ".md", ".txt"}:
            continue
        if path.is_symlink() or not path.is_file() or len(files) >= 5:
            raise ValueError("Invalid file")
        data = path.read_bytes() if path.stat().st_size <= budget else b""
        if not data:
            raise ValueError("Empty or oversized file")
        budget -= len(data)
        files.append(dict(name=path.name, data=base64.b64encode(data).decode()))
    send(event="done", text=answer, files=files)


if __name__ == "__main__":
    main()
