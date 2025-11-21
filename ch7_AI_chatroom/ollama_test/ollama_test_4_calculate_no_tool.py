import subprocess
from ollama import chat, ChatResponse

# ============================================================
# 🔧【超參數設定區】— 使用者最常調整的配置（放在最上方最方便）
# ============================================================
MODEL_NAME = "llama3.2"
# MODEL_NAME = "deepseek-r1:1.5b" #如果需要思考的過程
# MODEL_NAME = "gemma3:270m"  # 相對最輕量模型
# MODEL_NAME = "gemma3:4b"  # 如果需要 Vision 模型
A=54848
B=83924

SYSTEM_PROMPT = (
    "你現在是最棒的精算師，負責詳細的計算過程也可以參考提供的資訊回答問題。\n"
    "回答時可以自然地運用以上資訊做說明。"
)

USER_PROMPT = f"""
以下是兩個參數：
A = {A}
B = {B}

請你一步一步的思考依照我提供的 A 和 B 說明加法過程。
請用自然語氣幫我用人類能懂的方式解釋為什麼會得到這個結果。
"""
# 🧩 可調整的 LLM 參數（建議範圍都標示好了）
MAX_TOKENS   = 512       # 建議：1 ~ 4096（依模型支援）
TEMPERATURE  = 0.0      # 建議：0.0 ~ 1.5（0 = 穩定、1.5 = 創意）
TOP_P        = 1.0      # 建議：0.1 ~ 1.0（1.0 = 不限制）
STREAM        = True    # True = 逐步輸出（流式模式）
# ============================================================


def ensure_model_available(model_name: str):
    """
    確認模型是否存在，如果沒有就自動執行 `ollama pull <model>` 下載。
    """
    try:
        # 先用 `ollama show <model>` 測試模型是否存在
        subprocess.run(
            ["ollama", "show", model_name],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        print(f"✅ 模型已存在：{model_name}")
    except subprocess.CalledProcessError as e:
        print(f"⚠️ 找不到模型 {model_name}，準備執行 `ollama pull {model_name}` 下載...")
        pull_result = subprocess.run(
            ["ollama", "pull", model_name],
            check=False,
            text=True,
        )
        if pull_result.returncode != 0:
            raise RuntimeError(f"❌ 下載模型失敗：{model_name}，請到終端機手動測試 `ollama pull {model_name}`")

        print(f"✅ 模型下載完成：{model_name}")

def generate_with_ollama(
    model_name: str,
    prompt: str,
    system_prompt: str = "",
    max_tokens: int = 128,
    temperature: float = 0.7,
    top_p: float = 1.0,
    stream: bool = False,
):
    ensure_model_available(model_name)

    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user",   "content": prompt},
    ]

    # 呼叫 API
    response = chat(
        model=model_name,
        messages=messages,
        stream=stream,
        options={
            "max_tokens": max_tokens,
            "temperature": temperature,
            "top_p": top_p
        }
    )

    print("=======================================")
    print(f"🧠 System Prompt：{system_prompt}")
    print(f"👤 User Prompt：{prompt}")
    print("=======================================")

    # 🔥 如果是 streaming 模式
    if stream:
        print("📄 模型回覆（streaming）：\n")
        full_text = ""
        for chunk in response:   # 迭代 generator
            delta = chunk["message"]["content"] if "message" in chunk else ""
            print(delta, end="", flush=True)
            full_text += delta
        print("\n=======================================")
        return full_text

    # 🔥 非 streaming 模式（回傳 ChatResponse）
    print("📄 模型回覆（non-stream）：\n")
    print(response.message.content)
    print("=======================================")

    return response.message.content




# ============================================================
# 🏁 主程式入口
# ============================================================
if __name__ == "__main__":
    generated = generate_with_ollama(
        model_name=MODEL_NAME,
        prompt=USER_PROMPT,
        system_prompt=SYSTEM_PROMPT,
        max_tokens=MAX_TOKENS,
        temperature=TEMPERATURE,
        top_p=TOP_P,
        stream=STREAM
    )
    print("實際的答案為",{A+B})
