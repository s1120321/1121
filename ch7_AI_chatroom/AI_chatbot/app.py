import subprocess
from flask import Flask, render_template, request, jsonify, send_from_directory
from flask_socketio import SocketIO, emit
import os
import json
from datetime import datetime
import uuid
import re
import time

# === 引入 Ollama 的 Python Client，用來呼叫本地 LLM ===
from ollama import Client


# ============================================================
# 🔧【LLM 超參數設定區（使用者最常調整的配置）】
# ============================================================
# ▸ 想換模型只要改這裡
# OLLAMA_MODEL = "llama3.2:3b"
# OLLAMA_MODEL = "deepseek-r1:1.5b"
OLLAMA_MODEL = "gemma3:4b" # 如果需要 Vision 模型（看圖）
# OLLAMA_MODEL = "llama3.2-vision"   # 如果需要 Vision 模型（看圖）

# ▸ AI 扮演角色（System Prompt）
SYSTEM_PROMPT = (
    "你現在是一個最棒的聊天助理，懂台灣文化，"
    "並且會根據使用者的語氣、內容給出自然與友善的回答。"
)

# ▸ 超參數（Options）會傳給 Ollama 的 options={}
MAX_TOKENS  = 512     # 建議：50~4096（依模型支援）
TEMPERATURE = 0.7     # 0.0 = 穩定保守，1.5 = 更有創意
TOP_P       = 1.0     # 0.1~1.0，1.0為最自由
# （你也能加入 top_k、repeat_penalty 等，Ollama 也支援）
# ============================================================


# 建立 Flask 主應用
app = Flask(__name__)

# 建立 Socket.IO 伺服器（允許任何來源 CORS 連線）
socketio = SocketIO(app, cors_allowed_origins="*")

# 保存使用者連線資訊（key = socket.id, value = {"username": ...}）
clients = {}

# 保存聊天歷史（所有訊息會記在這個 list）
chat_history = []

# 最大歷史訊息數量（超過就從前面開始丟掉）
MAX_HISTORY = 100

# 初始化 Ollama Client，連接本機的 Ollama 伺服器
ollama_client = Client(host='http://localhost:11434')

# 聊天紀錄儲存目錄與檔案路徑
HISTORY_DIR = 'chat_history'
HISTORY_FILE = os.path.join(HISTORY_DIR, 'messages.json')

# 如果聊天紀錄資料夾不存在就建立
if not os.path.exists(HISTORY_DIR):
    os.makedirs(HISTORY_DIR)

# 上傳圖片存放目錄（給 /upload_image 用）
UPLOAD_DIR = "uploads"
if not os.path.exists(UPLOAD_DIR):
    os.makedirs(UPLOAD_DIR)


def ensure_model_available(model_name: str):
    """
    確認 Ollama 模型是否存在，如果沒有就自動執行 `ollama pull <model>` 下載。
    """
    try:
        # 用 `ollama show <model>` 測試模型是否存在
        subprocess.run(
            ["ollama", "show", model_name],
            check=True,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        print(f"✅ 模型已存在：{model_name}")
    except subprocess.CalledProcessError:
        # 找不到模型就試著自動下載
        print(f"⚠️ 找不到模型 {model_name}，準備執行 `ollama pull {model_name}` 下載...")
        pull_result = subprocess.run(
            ["ollama", "pull", model_name],
            check=False,
            text=True,
        )
        if pull_result.returncode != 0:
            # 若下載失敗，提醒使用者手動到終端機測試
            raise RuntimeError(f"❌ 下載模型失敗：{model_name}，請到終端機手動測試 `ollama pull {model_name}`")

        print(f"✅ 模型下載完成：{model_name}")


# 啟動時先確保模型存在
ensure_model_available(OLLAMA_MODEL)


def load_chat_history():
    """
    從硬碟載入聊天歷史（若有 messages.json 的話）。
    """
    global chat_history
    if os.path.exists(HISTORY_FILE):
        try:
            with open(HISTORY_FILE, 'r', encoding='utf-8') as f:
                chat_history = json.load(f)
        except Exception as e:
            print(f"載入歷史訊息出錯: {e}")
            chat_history = []
    else:
        chat_history = []


def save_chat_history():
    """
    將目前 chat_history 寫回 messages.json 檔案。
    """
    try:
        with open(HISTORY_FILE, 'w', encoding='utf-8') as f:
            json.dump(chat_history, f, ensure_ascii=False)
    except Exception as e:
        print(f"保存歷史訊息出錯: {e}")


@app.route('/clear_history', methods=['POST'])
def clear_history():
    """
    清除聊天紀錄 API：
    - 清空記憶體中的 chat_history
    - 刪除 messages.json
    - 刪除 uploads 資料夾底下所有已上傳圖片
    """
    global chat_history
    chat_history = []  # 清空記憶體中的歷史

    # ① 刪除聊天紀錄檔案
    if os.path.exists(HISTORY_FILE):
        os.remove(HISTORY_FILE)

    # ② 刪除所有已上傳的圖片檔案
    if os.path.exists(UPLOAD_DIR):
        for filename in os.listdir(UPLOAD_DIR):
            file_path = os.path.join(UPLOAD_DIR, filename)
            # 只刪檔案，不動資料夾
            if os.path.isfile(file_path):
                try:
                    os.remove(file_path)
                    print(f"🗑 已刪除圖片：{file_path}")
                except Exception as e:
                    print(f"⚠️ 刪除圖片失敗 {file_path}: {e}")

    return jsonify({"status": "success", "message": "歷史紀錄與圖片已清除"})


# 啟動時載入舊有聊天紀錄
load_chat_history()


@app.route('/')
def index():
    """
    主頁：回傳聊天介面的 HTML 模板。
    """
    return render_template('index.html')


@app.route('/static/<path:path>')
def serve_static(path):
    """
    提供 /static 底下的靜態資源（CSS、JS）。
    """
    return send_from_directory('static', path)


@app.route('/get_history')
def get_history():
    """
    回傳所有聊天歷史給前端（用於頁面載入時顯示舊訊息）。
    """
    return jsonify(chat_history)


@socketio.on('connect')
def handle_connect():
    """
    有新的 Socket.IO 連線時觸發：
    - 建立一個 client entry，先只記 socket id，名稱之後透過 'join' 事件設定。
    """
    client_id = request.sid
    clients[client_id] = {"username": None}
    print(f'客戶端已連線: {client_id}')


@socketio.on('disconnect')
def handle_disconnect():
    """
    Socket.IO 連線中斷時觸發：
    - 移除該用戶
    - 若有使用者名稱，廣播「某人離開」
    - 更新線上人數
    """
    client_id = request.sid
    if client_id in clients:
        username = clients[client_id].get("username")
        if username:
            emit('user_left', {
                'username': username,
                'timestamp': datetime.now().isoformat()
            }, broadcast=True)

        del clients[client_id]
        emit('user_count', {'count': count_users()}, broadcast=True)

    print(f'客戶端已斷開連線: {client_id}')


@socketio.on('join')
def handle_join(data):
    """
    使用者加入聊天室事件：
    - 設定該連線對應的 username
    - 廣播「某人加入」
    - 更新線上人數
    """
    client_id = request.sid
    username = data.get('username')

    if client_id in clients:
        clients[client_id]["username"] = username

        emit('user_joined', {
            'username': username,
            'timestamp': datetime.now().isoformat()
        }, broadcast=True)

        emit('user_count', {'count': count_users()}, broadcast=True)

        print(f'用戶 {username} 已加入聊天室')


@socketio.on('send_message')
def handle_send_message(data):
    """
    處理前端送來的聊天訊息：
    1. 先把 user 訊息存到 chat_history，並廣播給其他用戶
    2. 整理對話歷史成 Ollama 的 messages 格式（含 system + user + assistant）
    3. 呼叫 Ollama 進行流式回應，並透過 chat_start / chat_stream / chat_end 推送給前端
    """
    print("收到前端訊息：", data)

    # ---------------------------------------------
    # 1) 先存 user 訊息
    # ---------------------------------------------
    user_message = {
        'content': data.get('content'),
        'username': data.get('username'),
        'timestamp': data.get('timestamp'),
        'id': str(uuid.uuid4()),
        'image': data.get('image'),           # 給 LLM 用的檔案路徑（本機實體路徑）
        'image_url': data.get('image_url'),   # 給前端預覽用的 URL（/uploads/xxx.jpg）
    }
    chat_history.append(user_message)
    # 若訊息數超過上限，從最舊的開始丟掉
    if len(chat_history) > MAX_HISTORY:
        chat_history.pop(0)
    save_chat_history()

    # 把使用者訊息即時推給其他用戶（自己這端已經先渲染了）
    emit('chat_message', user_message, broadcast=True, include_self=False)

    # ---------------------------------------------
    # 2) 將聊天紀錄整理成 Ollama messages
    # ---------------------------------------------
    ollama_messages = []

    # 尋找最新使用者名稱（避免空字串）
    latest_username = None
    for msg in reversed(chat_history):
        if msg['username'] != 'AI Bot':
            latest_username = msg['username']
            break
    if latest_username is None:
        latest_username = "Unknown User"

    # 舊版訊息中可能有 "user name is ...\ncontent is ..." 格式，這裡先清理掉
    username_pattern = re.compile(r"user name is .*?\ncontent is ")

    # 先放入 system prompt，定義 AI 的角色設定
    ollama_messages.append({
        "role": "system",
        "content": SYSTEM_PROMPT
    })

    # 把歷史訊息轉成 Ollama 的 messages 格式
    for i, msg in enumerate(chat_history):
        if msg['username'] == 'AI Bot':
            # AI 以前的回覆 → assistant role
            ollama_messages.append({
                'role': 'assistant',
                'content': msg['content']
            })
        else:
            # 一般使用者訊息處理
            cleaned_content = re.sub(username_pattern, '', msg['content'])
            image_path = msg.get('image')  # 可能是 None

            if i == len(chat_history) - 1:
                # ✅ 只對最新一則使用者訊息加上 current time + username
                message_time = datetime.now().strftime("%H:%M")
                formatted_content = (
                    f"current time: [{message_time}]. "
                    f"user name is {latest_username}\n"
                    f"content is {cleaned_content}"
                )

                # 組出 user payload（最新一則訊息）
                user_payload = {
                    'role': 'user',
                    'content': formatted_content,
                }

                # ✅ 如果這則訊息有圖片，就加入 images 欄位給 Vision 模型使用
                if image_path:
                    user_payload['images'] = [image_path]

                ollama_messages.append(user_payload)

            else:
                # 過去訊息只用純文字
                ollama_messages.append({
                    'role': 'user',
                    'content': cleaned_content
                })

    # ---------------------------------------------
    # 3) 使用流式回應（Streaming）
    # ---------------------------------------------
    stream = ollama_client.chat(
        model=OLLAMA_MODEL,
        messages=ollama_messages,
        stream=True,
        options={
            "max_tokens": MAX_TOKENS,
            "temperature": TEMPERATURE,
            "top_p": TOP_P
        }
    )

    ai_content = ""                  # 用來累積完整的 AI 回覆文字
    ai_message_id = str(uuid.uuid4())  # 給前端識別這一則 AI 訊息

    # 通知前端「AI 開始打字」，先建一個空的訊息框
    emit('chat_start', {'id': ai_message_id, 'username': 'AI Bot'}, broadcast=True)

    # 逐 chunk 推送 AI 的內容，達到打字機效果
    for chunk in stream:
        if 'message' in chunk and 'content' in chunk['message']:
            next_text = chunk['message']['content']
            ai_content += next_text
            emit('chat_stream', {'id': ai_message_id, 'content': next_text}, broadcast=True)

    # 一次性存下完整的 AI 回覆（聊天室紀錄用）
    ai_message = {
        'id': ai_message_id,
        'content': ai_content,
        'username': 'AI Bot',
        'timestamp': datetime.now().isoformat(),
    }
    chat_history.append(ai_message)

    # 超過上限就丟掉最舊的
    if len(chat_history) > MAX_HISTORY:
        chat_history.pop(0)

    save_chat_history()

    # 通知前端這次 AI 回覆完成（可以關掉 loading 動畫之類的）
    emit('chat_end', {'id': ai_message_id}, broadcast=True)

    print("AI 回覆:", ai_content)


@socketio.on('typing')
def handle_typing(data):
    """
    使用者正在輸入事件：
    - 將「某某正在輸入」廣播給其他用戶。
    """
    client_id = request.sid
    if client_id in clients:
        emit('typing', {
            'username': data.get('username'),
            'timestamp': data.get('timestamp')
        }, broadcast=True, include_self=False)


@socketio.on('change_username')
def handle_change_username(data):
    """
    使用者變更名稱事件：
    - 更新 clients 裡的 username
    - 廣播名稱變更訊息給所有人
    """
    client_id = request.sid
    old_username = data.get("oldUsername")
    new_username = data.get("newUsername")

    if client_id in clients:
        clients[client_id]["username"] = new_username

    emit('user_changed_name', {
        "oldUsername": old_username,
        "newUsername": new_username
    }, broadcast=True)

    print(f'用戶 {old_username} 更改名稱為 {new_username}')


def count_users():
    """
    計算目前聊天室內「已設定 username」的使用者數量。
    """
    return len([c for c in clients.values() if c.get("username") is not None])


@app.route('/uploads/<path:filename>')
def uploaded_file(filename):
    """
    提供前端存取上傳圖片的 URL：
    - /uploads/<檔名> → 對應 UPLOAD_DIR/<檔名>
    """
    return send_from_directory(UPLOAD_DIR, filename)


@app.route('/upload_image', methods=['POST'])
def upload_image():
    """
    處理圖片上傳：
    - 接收前端傳來的檔案
    - 儲存到 UPLOAD_DIR
    - 回傳：
        - path：後端 / LLM 使用的本機絕對路徑
        - url ：前端 <img src="..."> 使用的網址
    """
    if 'file' not in request.files:
        return jsonify({"error": "No file uploaded"}), 400

    file = request.files['file']
    filename = f"{uuid.uuid4()}.jpg"              # 產生唯一檔名
    file_path = os.path.join(UPLOAD_DIR, filename)
    file.save(file_path)                          # 寫入硬碟

    abs_path = os.path.abspath(file_path)         # 給 Ollama 用的實體路徑
    url_path = f"/uploads/{filename}"             # 給前端 <img src="..."> 用的網址

    return jsonify({
        "status": "success",
        "path": abs_path,       # 後端 / LLM 用
        "url": url_path         # 前端預覽用
    })


if __name__ == '__main__':
    # 確保 templates 資料夾存在（放 index.html）
    if not os.path.exists('templates'):
        os.makedirs('templates')

    # 啟動 Flask + Socket.IO 伺服器
    socketio.run(app, host='0.0.0.0', port=5000, debug=True)
