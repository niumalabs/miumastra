ARG BASE=niuma-hermes:local
FROM ${BASE}
USER root
# Offline, pinned official SDK and native arm64 runtime. No host mounts at execution.
COPY wheels/*.whl /opt/wheels/
RUN /opt/hermes/.venv/bin/python -c "import glob,zipfile,sysconfig,pathlib; site=sysconfig.get_paths()['purelib']; [zipfile.ZipFile(w).extractall(site) for w in glob.glob('/opt/wheels/*.whl')]; [p.chmod(0o555) for p in (pathlib.Path(site)/'deepseek_harness_runtime/runtime').glob('deepseek-harness-sdk-runtime-linux-*')]" && \
    /opt/hermes/.venv/bin/python -c "import docx,openpyxl,pptx,deepseek_harness,run_agent"
COPY --chmod=0555 worker.py /opt/niuma/runner.py
COPY --chmod=0444 office.py /opt/niuma/niuma_office.py
RUN /opt/hermes/.venv/bin/python -c "import sysconfig,shutil; shutil.copy('/opt/niuma/niuma_office.py',sysconfig.get_paths()['purelib'])" && \
    /opt/hermes/.venv/bin/python -I -c "import niuma_office"
ENV PATH="/opt/hermes/.venv/bin:${PATH}" HOME=/tmp/home HERMES_HOME=/tmp/home/hermes HERMES_WRITE_SAFE_ROOT=/tmp/work HERMES_TELEMETRY=off PYTHONUNBUFFERED=1
USER 10000:10000
WORKDIR /tmp
ENTRYPOINT ["/usr/bin/timeout","-k","3","420","/opt/hermes/.venv/bin/python","/opt/niuma/runner.py"]
CMD []
