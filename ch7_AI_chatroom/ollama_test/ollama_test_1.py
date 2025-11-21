# 匯入 Ollama 提供的 Client 類別，用來與本地模型互動
from ollama import Client

# ============================================================
# 🔧【可調整區： User Prompt】
# ============================================================
USER_PROMPT   = "為什麼天空是藍色的？"
MODEL_NAME    = "llama3.2"
# ============================================================

# 建立 Client，連線到本機 Ollama
client = Client(
    host='http://localhost:11434',
)

# 🧠 定義對話訊息（支援 system + user）
messages = [
    {
        'role': 'user',
        'content': USER_PROMPT
    }
]

# 傳送訊息給指定模型，並取得回應
response = client.chat(
    model=MODEL_NAME,
    messages=messages
)

# 🖨️ 整理並印出資訊
print("==================================")
print("👤 User Prompt：", USER_PROMPT)
print("==================================")
print("✅ 使用模型：", response.model)
print("----------------------------------")
print("🤖 AI 回答內容：\n")
print(response.message.content)
print("==================================")
