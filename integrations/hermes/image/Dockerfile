ARG BASE
FROM ${BASE}
USER root
COPY --chmod=0555 worker.py /opt/niuma/worker.py
ENV PYTHONPATH=/opt/hermes HOME=/opt/data HERMES_HOME=/opt/data PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
USER 10000:10000
WORKDIR /opt/data
ENTRYPOINT ["/bin/sleep"]
CMD ["infinity"]
