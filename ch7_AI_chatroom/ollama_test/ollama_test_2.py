import subprocess
from ollama import chat, ChatResponse

# ============================================================
# 🔧【基本設定】— 使用者只需改這兩項就能體驗 Prompt 差異
# ============================================================
# MODEL_NAME = "llama3.2" # 你要使用的 LLM 模型名稱，可以改成llama3.2:3b 和gemma3:270m 等等
# MODEL_NAME = "deepseek-r1:1.5b" #如果需要思考的過程
MODEL_NAME = "gemma3:270m"  # 相對最輕量模型
# MODEL_NAME = "gemma3:4b"  # 如果需要 Vision 模型

SYSTEM_PROMPT = "你現在是最棒的助手，懂台灣的場景。"  
USER_PROMPT   = "台灣最高的山是什麼？"
# ============================================================


def ensure_model_available(model_name: str):
    """
    確認模型是否存在；如果找不到，就自動執行 `ollama pull <model>` 下載。
    """
    try:
        subprocess.run(
            ["ollama", "show", model_name],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        print(f"✅ 模型已存在：{model_name}")
    except subprocess.CalledProcessError:
        print(f"⚠️ 找不到模型 {model_name}，開始下載中...")
        pull_result = subprocess.run(
            ["ollama", "pull", model_name],
            check=False,
            text=True,
        )
        if pull_result.returncode != 0:
            raise RuntimeError(f"❌ 模型下載失敗：{model_name}")

        print(f"✅ 模型下載完成：{model_name}")


def run_ollama_with_prompts(
    model_name: str,
    system_prompt: str,
    user_prompt: str,
) -> str:
    """
    使用 Ollama 執行 system + user prompt 的對話。
    模型若不存在會自動下載。
    """
    # Step 1：確保模型可用（自動下載）
    ensure_model_available(model_name)

    # Step 2：準備訊息格式（system + user）
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user",   "content": user_prompt},
    ]

    # Step 3：呼叫 Ollama 完成推論
    response: ChatResponse = chat(
        model=model_name,
        messages=messages,
        stream=False,
    )

    # Step 4：印出訊息
    print("=======================================")
    print(f"✅ 使用模型：{response.model}")
    print(f"🧠 System Prompt：{system_prompt}")
    print(f"👤 User Prompt：{user_prompt}")
    print("---------------------------------------")
    print("📄 模型回覆：\n")
    print(response.message.content)
    print("=======================================")

    return response.message.content


# ============================================================
# 🏁 主程式入口
# ============================================================
if __name__ == "__main__":
    reply = run_ollama_with_prompts(
        model_name=MODEL_NAME,
        system_prompt=SYSTEM_PROMPT,
        user_prompt=USER_PROMPT,
    )
