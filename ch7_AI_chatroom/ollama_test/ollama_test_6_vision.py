import os
import subprocess
from ollama import chat, ChatResponse

# ============================================================
# 🔧【超參數設定區】— 使用者最常調整的配置（放在最上方最方便）
# ============================================================
# ⚠ 建議使用支援 Vision 的模型，例如： "llama3.2-vision", "gemma3:4b"或更高,"llava", "phi3-vision" 等
MODEL_NAME    = "gemma3:4b"   # 你要使用的模型名稱

SYSTEM_PROMPT = "你現在是最棒的助手，懂台灣的場景，會一步一步說明你怎麼觀察圖片。"
USER_PROMPT   = "請你一步一步的思考這個圖片是什麼場景呢？"

# 要讓模型看的圖片路徑（請改成你自己的檔案）
IMAGE_PATH = "ollama_test/test.jpg"         # 例如: "./images/street_view.png"

# 🧩 可調整的 LLM 參數
MAX_TOKENS    = 256     # 建議：1 ~ 4096（依模型支援）
TEMPERATURE   = 0.2     # 0.0 ~ 1.5：越高越發散
TOP_P         = 1.0     # 0.1 ~ 1.0：1.0 表示不限制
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
    except subprocess.CalledProcessError:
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
    image_path: str | None = None,
    max_tokens: int = 128,
    temperature: float = 0.7,
    top_p: float = 1.0,
    stream: bool = False,
):
    """
    使用 Ollama 進行文字／圖片混合輸入的生成。

    image_path:
        - 若為 None：純文字對話
        - 若為 路徑字串：會將該圖片一併送入模型（需支援 Vision 的模型）
    """
    ensure_model_available(model_name)

    # user message：文字 +（可選的）圖片
    user_message = {
        "role": "user",
        "content": prompt,
    }

    # 如果有指定圖片，確認檔案存在，然後加到 message 裡
    if image_path is not None:
        if not os.path.exists(image_path):
            raise FileNotFoundError(f"❌ 找不到圖片檔案：{image_path}")
        # Ollama Python SDK 支援直接傳檔案路徑在 images 陣列中:contentReference[oaicite:1]{index=1}
        user_message["images"] = [image_path]

    messages = [
        {"role": "system", "content": system_prompt},
        user_message,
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
    if image_path:
        print(f"🖼 圖片路徑：{image_path}")
    print("=======================================")

    # 🔥 如果是 streaming 模式
    if stream:
        print("📄 模型回覆（streaming）：\n")
        full_text = ""
        for chunk in response:   # 迭代 generator
            # 視 SDK 版本而定，可能是物件或 dict，這裡用較保守的寫法
            try:
                delta = chunk["message"]["content"]
            except TypeError:
                # 若 chunk 是物件而非 dict，可改為 chunk.message.content
                delta = getattr(getattr(chunk, "message", ""), "content", "")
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
        image_path=IMAGE_PATH,         # 👈 把圖片路徑丟進來
        max_tokens=MAX_TOKENS,
        temperature=TEMPERATURE,
        top_p=TOP_P,
        stream=STREAM,
    )
