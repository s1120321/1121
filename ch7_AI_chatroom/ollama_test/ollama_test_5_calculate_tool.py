import subprocess
import re                     # 👈 用來從 USER_PROMPT 裡抓 A、B 的數字
from datetime import datetime
from ollama import chat, ChatResponse

# ============================================================
# 🔧【基本 LLM 設定區】── 模型、時間、System Prompt
# ============================================================

MODEL_NAME = "llama3.2"
# MODEL_NAME = "deepseek-r1:1.5b"  # 如果需要思考過程
# MODEL_NAME = "gemma3:270m"       # 較輕量模型
# MODEL_NAME = "gemma3:4b"         # 也支援 Vision 的版本

# 1️⃣ 先把「現在時間」算好，專門給 System Prompt 使用
now = datetime.now()
CURRENT_TIME_STR = now.strftime("%Y-%m-%d %H:%M:%S")

# 2️⃣ System Prompt：專門放「系統提供的背景資訊」，例如現在時間
SYSTEM_PROMPT = (
    "你現在是最棒的精算師，負責詳細的計算過程也可以參考提供的資訊回答問題。\n"
    f"現在系統時間是：{CURRENT_TIME_STR}。\n"
    "回答時可以自然地運用以上資訊做說明。"
)

# 3️⃣ User Prompt（原始版）：這裡「直接寫死」 A 跟 B 的數值
#    ✅ 你之後只要改這裡的數字，Python 會自動重新解析 & 計算
USER_PROMPT_RAW = """
以下是兩個參數：
A = 54848
B = 83924

請你一步一步的思考依照我提供的 A 和 B 說明加法過程。
請用自然語氣幫我用人類能懂的方式解釋為什麼會得到這個結果。
"""

# 🧩 可調整的 LLM 參數
MAX_TOKENS  = 16      # 建議：1 ~ 4096（依模型支援）
TEMPERATURE = 0.0     # 建議：0.0 ~ 1.5（0 = 穩定、1.5 = 創意）
TOP_P       = 1.0     # 建議：0.1 ~ 1.0（1.0 = 不限制）
STREAM      = True    # True = 逐步輸出（流式模式）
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
    except subprocess.CalledProcessError:
        print(f"⚠️ 找不到模型 {model_name}，準備執行 `ollama pull {model_name}` 下載...")
        pull_result = subprocess.run(
            ["ollama", "pull", model_name],
            check=False,
            text=True,
        )
        if pull_result.returncode != 0:
            raise RuntimeError(
                f"❌ 下載模型失敗：{model_name}，請到終端機手動測試 `ollama pull {model_name}`"
            )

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
    """
    呼叫 Ollama 的 chat API，支援：
    - system_prompt：定義 AI 角色 / 背景
    - prompt（user prompt）：使用者提問
    - max_tokens / temperature / top_p：超參數
    - stream：是否流式輸出
    """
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
            "top_p": top_p,
        },
    )

    print("=======================================")
    print(f"🧠 System Prompt：{system_prompt}")
    print(f"👤 User Prompt：{prompt}")
    print("=======================================")

    # 🔥 如果是 streaming 模式（回傳 generator，一段段印出）
    if stream:
        print("📄 模型回覆（streaming）：\n")
        full_text = ""
        for chunk in response:   # 迭代 generator
            delta = chunk["message"]["content"] if "message" in chunk else ""
            print(delta, end="", flush=True)
            full_text += delta
        print("\n=======================================")
        return full_text

    # 🔥 非 streaming 模式（一次拿完整回覆）
    print("📄 模型回覆（non-stream）：\n")
    print(response.message.content)
    print("=======================================")

    return response.message.content


# ============================================================
# 🏁 主程式入口：從 USER_PROMPT_RAW 解析 A/B，Python 做計算，再塞回 Prompt
# ============================================================
if __name__ == "__main__":
    # 1️⃣ 從 USER_PROMPT_RAW 中用 regex 抓出 A、B 的數字
    match = re.search(r"A\s*=\s*(\d+).*?B\s*=\s*(\d+)", USER_PROMPT_RAW, re.S)
    if not match:
        raise ValueError("❌ 無法從 USER_PROMPT_RAW 中找到 A 和 B，請確認格式為 'A = 數字'、'B = 數字'")

    A = int(match.group(1))
    B = int(match.group(2))
    CALC_RESULT = A + B

    print(f"📌 從 USER_PROMPT 解析到：A = {A}, B = {B}，Python 計算結果：A + B = {CALC_RESULT}")

    # 2️⃣ 建立「最終要送給模型的 User Prompt」
    #    ✅ 保留原本 USER_PROMPT_RAW
    #    ✅ 再由 Python 補上一行「實際計算結果」
    FINAL_USER_PROMPT = (
        USER_PROMPT_RAW
        + "\n（以下由 Python 自動補充）\n"
        + f"Python 實際計算：A + B = {CALC_RESULT}\n"
        + "請你根據上面的資訊，用自然語氣說明這個計算過程。\n"
    )

    # 3️⃣ 呼叫模型
    generated = generate_with_ollama(
        model_name=MODEL_NAME,
        prompt=FINAL_USER_PROMPT,     # 👈 已包含原始敘述 + Python 計算結果
        system_prompt=SYSTEM_PROMPT,  # 👈 已包含現在時間
        max_tokens=MAX_TOKENS,
        temperature=TEMPERATURE,
        top_p=TOP_P,
        stream=STREAM,
    )
    print("實際的答案為",{A+B})
