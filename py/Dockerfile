FROM python:3.13-slim
WORKDIR /app
RUN useradd -m appuser
COPY py/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY py/app ./app
USER appuser
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=4s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')" || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
