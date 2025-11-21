// =======================================
// Mermaid 初始化（流程圖 / UML 等語法支援）
// =======================================
mermaid.initialize({
  startOnLoad: false  // 我們自己在訊息更新後手動呼叫 mermaid.init
});

// =======================================
// 圖片相關狀態（與一次訊息綁在一起）
// =======================================
let pendingImagePath = null;   // 這次要一起送出的圖片「後端實體路徑」（給 LLM 用）
let pendingImageUrl  = null;   // 這次訊息的圖片「前端 URL」（給 <img> 顯示用）
let isUploadingImage = false;  // 圖片是否正在上傳中（避免還沒上傳完就送出）

// jQuery DOM Ready
$(document).ready(function () {
  // =======================================
  // 使用者暱稱初始化（暫存在 sessionStorage）
  // =======================================
  let username = sessionStorage.getItem('chat_username');
  if (!username) {
    username = '使用者' + Math.floor(Math.random() * 1000);
    sessionStorage.setItem('chat_username', username);
  }

  let socket;              // Socket.IO 連線物件
  let isConnected = false; // 是否已成功連線到後端

  // =======================================
  // 更新連線狀態顯示（上方小條狀提示）
  // =======================================
  function updateConnectionStatus(status, message) {
    isConnected = status;
    if (status) {
      $('#connection-status')
        .text('已連線')
        .css('background-color', '#d4edda');
      setTimeout(() => {
        $('#connection-status').fadeOut();
      }, 3000);
    } else {
      $('#connection-status')
        .show()
        .text(message || '連線中斷')
        .css('background-color', '#f8d7da');
    }
  }

  // =======================================
  // 載入歷史訊息（開頁時從 /get_history 取得）
  // =======================================
  function loadHistoryMessages() {
    $.ajax({
      url: "/get_history",
      method: "GET",
      dataType: "json",
      success: function (data) {
        $(".loading").remove();
        if (data && data.length > 0) {
          data.forEach(function (msg) {
            const isCurrentUser = msg.username === username;
            addMessage(
              msg.content,
              msg.username,
              msg.timestamp,
              isCurrentUser,
              msg.image_url || null  // 歷史訊息如有圖片一起顯示
            );
          });

          // 確保 Mermaid 語法轉換（避免重整後不轉）
          setTimeout(() => {
            mermaid.init(undefined, ".mermaid");
          }, 100);

          scrollToBottom();
        } else {
          addSystemMessage("歡迎來到聊天室！");
        }
      },
      error: function () {
        $(".loading").remove();
        addSystemMessage("無法載入歷史訊息");
      },
    });
  }

  // =======================================
  // 連線 Socket.IO，並綁定各種事件
  // =======================================
  function connectSocket() {
    // 建立連線
    socket = io();

    // 連上伺服器
    socket.on('connect', function () {
      updateConnectionStatus(true);
      // 通知後端「我進來了」
      socket.emit('join', {
        username: username,
        timestamp: new Date().toISOString()
      });
    });

    // 斷線
    socket.on('disconnect', function () {
      updateConnectionStatus(false, '連線中斷');
    });

    // 連線錯誤
    socket.on('connect_error', function () {
      updateConnectionStatus(false, '連線錯誤');
    });

    // 有人加入聊天室
    socket.on('user_joined', function (data) {
      addSystemMessage(`${data.username} 加入了聊天`);
    });

    // 有人離開聊天室
    socket.on('user_left', function (data) {
      addSystemMessage(`${data.username} 離開了聊天`);
    });

    // 有人改名
    socket.on('user_changed_name', function (data) {
      addSystemMessage(`${data.oldUsername} 更改名稱為 ${data.newUsername}`);
    });

    // ==============================
    // AI 回覆：開始（建立 AI 泡泡框）
    // ==============================
    socket.on('chat_start', function (data) {
      let messageId = `msg-ai-${Date.now()}`;  // 生成唯一 ID

      let messageHtml = `
        <div id="${messageId}" class="message other-message ai-pending clearfix">
          <div class="user-info"><span class="user-name">${data.username}</span></div>
          <div class="message-content"></div>
          <div class="message-time">
            ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
      `;
      $('#chat-messages').append(messageHtml);

      // 記錄這次 AI 回覆所用的訊息 DOM id
      socket.currentAiMessageId = messageId;

      scrollToBottom();
    });

    // ==============================
    // AI 回覆：流式中（逐段更新內容）
    // ==============================
    socket.on('chat_stream', function (data) {
      let aiMessageElement = document.getElementById(socket.currentAiMessageId);
      if (!aiMessageElement) return; // 保險：DOM 消失就不處理

      let messageContent = aiMessageElement.querySelector(".message-content");

      // 累積完整文字（方便做 Markdown + highlight）
      aiMessageElement.dataset.fullText =
        (aiMessageElement.dataset.fullText || "") + data.content;

      // 用我們的 Markdown + Mermaid + Highlight pipeline 跑一次
      messageContent.innerHTML = formatMessageContent(aiMessageElement.dataset.fullText);

      // 稍後執行程式碼高亮和 Mermaid 解析
      requestAnimationFrame(() => {
        document.querySelectorAll("pre code").forEach((block) => {
          hljs.highlightElement(block);
        });
        mermaid.init(undefined, ".mermaid");
      });

      scrollToBottom();
    });

    // ==============================
    // chat_message：包括 AI 最終完整訊息 & 一般使用者訊息
    // ==============================
    socket.on('chat_message', function (data) {
      if (data.username === "AI Bot") {
        // 如果前面有用 chat_start 開好泡泡，這裡用完整內容覆蓋
        let aiMessageElement = document.getElementById(socket.currentAiMessageId);
        if (aiMessageElement) {
          aiMessageElement.dataset.isComplete = "true";
          aiMessageElement.querySelector(".message-content").innerHTML =
            formatMessageContent(data.content);
          // 修改 id，避免下一輪 AI 再覆蓋同一個 DOM
          aiMessageElement.id = `msg-ai-${Date.now()}`;
        } else {
          // 理論上不太會發生（沒 chat_start 就先畫一個）
          addMessage(
            data.content,
            data.username,
            data.timestamp,
            false,
            data.image_url || null
          );
        }
      } else {
        // 一般使用者訊息（可能是自己，也可能是別人）
        const isCurrentUser = data.username === username;
        addMessage(
          data.content,
          data.username,
          data.timestamp,
          isCurrentUser,
          data.image_url || null
        );
      }

      scrollToBottom();
    });

    // 線上人數更新
    socket.on('user_count', function (data) {
      $('#online-count').text(data.count);
    });

    // 有人正在輸入
    socket.on('typing', function (data) {
      if (data.username !== username) {
        showTypingIndicator(data.username);
      }
    });
  }

  // =======================================
  // 將文字做 Markdown + Mermaid + Highlight.js 處理（給 AI 泡泡用）
  // =======================================
  function formatMessageContent(content) {
    content = content.trim();

    // 1) 用 marked 解析整段 Markdown
    let parsedMarkdown = marked.parse(content);

    // 2) 清理 XSS
    let safeHtml = DOMPurify.sanitize(parsedMarkdown);

    // 3) 處理 ```mermaid``` 區塊 → 轉成 <div class="mermaid">...</div>
    safeHtml = safeHtml.replace(
      /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g,
      function (match, mermaidCode) {
        // 解碼 HTML 實體
        let decodedCode = mermaidCode
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&");

        return `<div class="mermaid">\n${decodedCode}\n</div>`;
      }
    );

    // 4) 一般程式碼區塊加上「複製」按鈕 + Highlight.js class
    safeHtml = safeHtml.replace(
      /<pre><code class="language-([\w]+)">([\s\S]*?)<\/code><\/pre>/g,
      function (match, lang, code) {
        if (lang === "mermaid") {
          // 已經在上一段處理過
          return match;
        }
        return `
          <div class="code-block">
            <button class="copy-btn" onclick="copyCode(this)">複製</button>
            <pre><code class="language-${lang} hljs">${code}</code></pre>
          </div>
        `;
      }
    );

    return safeHtml;
  }

  // =======================================
  // 發送訊息（支援文字 + 圖片）
  // =======================================
  function sendMessage() {
    const messageContent = $('#message-input').val().trim();

    // 若圖片仍在上傳中，提醒一下使用者
    if (isUploadingImage) {
      alert('圖片還在上傳中，請稍候一秒再送出喔～');
      return;
    }

    // 文字 or 圖片，只要有一個就可以發送
    if ((messageContent || pendingImagePath) && isConnected) {
      const messageData = {
        content: messageContent,
        username: username,
        timestamp: new Date().toISOString(),
        image: pendingImagePath,     // 後端 / LLM 使用的實體路徑
        image_url: pendingImageUrl   // 前端話框圖片預覽用 URL
      };

      console.log('送出前端訊息：', messageData);

      // 傳給後端
      socket.emit('send_message', messageData);

      // 前端自己先畫出來（本機即時顯示）
      addMessage(
        messageContent,
        username,
        messageData.timestamp,
        true,
        pendingImageUrl
      );

      // 清空輸入框
      $('#message-input').val('');

      // 重置這輪的圖片狀態
      pendingImagePath = null;
      pendingImageUrl  = null;

      scrollToBottom();
    }
  }

  // =======================================
  // 使用者按「改名字」按鈕
  // =======================================
  $('#change-name-btn').click(function () {
    let newUsername = prompt("請輸入您的新名稱：", username);

    if (newUsername && newUsername.trim() !== "" && newUsername !== username) {
      let oldUsername = username;
      username = newUsername.trim();
      sessionStorage.setItem('chat_username', username);  // 存到 sessionStorage

      // 告知後端有改名
      socket.emit('change_username', {
        oldUsername: oldUsername,
        newUsername: username
      });
    }
  });

  // =======================================
  // 加入一則訊息氣泡（左 / 右 + 文字 + 圖片）
  // =======================================
  function addMessage(content, sender, timestamp, isCurrentUser, imageUrl = null) {
    const formattedContent = formatMessageContent(content || "");
    const time = new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit'
    });

    // 若有圖片，加一段獨立的 <img>
    let imageHtml = "";
    if (imageUrl) {
      imageHtml = `
        <div class="message-image">
          <img src="${imageUrl}" alt="image" />
        </div>
      `;
    }

    const messageHtml = `
      <div class="message ${isCurrentUser ? 'user-message' : 'other-message'} clearfix">
        ${!isCurrentUser ? `<div class="user-info"><span class="user-name">${sender}</span></div>` : ''}
        <div class="message-content">
          ${imageHtml}
          ${formattedContent}
        </div>
        <div class="message-time">${time}</div>
      </div>
    `;

    $('#chat-messages').append(messageHtml);

    // 稍後再跑 Highlight 和 Mermaid
    requestAnimationFrame(() => {
      document.querySelectorAll("pre code").forEach((block) => {
        hljs.highlightElement(block);
      });
      mermaid.init(undefined, ".mermaid");
    });

    scrollToBottom();
  }

  // =======================================
  // 顯示「某某正在輸入...」的小提示
  // =======================================
  function showTypingIndicator(typingUsername) {
    const typingClass = `typing-${typingUsername.replace(/\s+/g, '-')}`;

    // 若已存在同一個使用者的提示，就只重置計時器
    if ($(`.${typingClass}`).length > 0) {
      clearTimeout($(`.${typingClass}`).data('timer'));
      const timer = setTimeout(() => {
        $(`.${typingClass}`).fadeOut(function () { $(this).remove(); });
      }, 3000);
      $(`.${typingClass}`).data('timer', timer);
      return;
    }

    // 建立新的提示 DOM
    const typingHtml = `
      <div class="${typingClass} typing-indicator">
        ${typingUsername} 正在輸入...
      </div>
    `;

    $('#chat-messages').append(typingHtml);

    const timer = setTimeout(() => {
      $(`.${typingClass}`).fadeOut(function () { $(this).remove(); });
    }, 3000);
    $(`.${typingClass}`).data('timer', timer);

    scrollToBottom();
  }

  // =======================================
  // 瀏覽器通知（未必每次都會用到）
  // =======================================
  function notifyNewMessage(sender, message) {
    if (Notification && Notification.permission === "granted") {
      const notification = new Notification("新訊息", {
        body: `${sender}: ${message}`,
        icon: "/api/placeholder/32/32"
      });

      notification.onclick = function () {
        window.focus();
        this.close();
      };

      setTimeout(() => notification.close(), 5000);
    } else if (Notification && Notification.permission !== "denied") {
      Notification.requestPermission();
    }
  }

  // =======================================
  // 系統訊息（例如：某人加入 / 離開）
  // =======================================
  function addSystemMessage(content) {
    const messageHtml = `<div class="connection-status">${content}</div>`;
    $('#chat-messages').append(messageHtml);
    scrollToBottom();
  }

  // =======================================
  // 滾動到訊息區最底部
  // =======================================
  function scrollToBottom() {
    const chatMessages = document.getElementById('chat-messages');
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  // =======================================
  // 發送「正在輸入」狀態給後端
  // =======================================
  let typingTimer;
  function sendTypingStatus() {
    if (isConnected) {
      clearTimeout(typingTimer);
      socket.emit('typing', {
        username: username,
        timestamp: new Date().toISOString()
      });
      typingTimer = setTimeout(() => {
        typingTimer = null;
      }, 1000);
    }
  }

  // =======================================
  // 綁定 UI 事件：送出按鈕、Enter 鍵、輸入框自動增高
  // =======================================
  $('#send-button').click(sendMessage);

  // 判斷是否為手機裝置（影響 Enter 行為）
  function isMobileDevice() {
    return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  }

  // Enter / Shift+Enter 行為
  $('#message-input').on('keydown', function (e) {
    if (e.key === "Enter") {
      if (isMobileDevice()) {
        // 手機：Enter = 換行
        e.preventDefault();
        let cursorPos = this.selectionStart;
        let text = $(this).val();
        let newText = text.substring(0, cursorPos) + "\n" + text.substring(cursorPos);
        $(this).val(newText);
        this.selectionStart = this.selectionEnd = cursorPos + 1;
      } else {
        // 桌機：Shift+Enter = 換行，Enter = 送出
        if (e.shiftKey) {
          e.preventDefault();
          let cursorPos = this.selectionStart;
          let text = $(this).val();
          let newText = text.substring(0, cursorPos) + "\n" + text.substring(cursorPos);
          $(this).val(newText);
          this.selectionStart = this.selectionEnd = cursorPos + 1;
        } else {
          e.preventDefault();
          sendMessage();
        }
      }
    }
  });

  // 輸入框自動增高 + 觸發「正在輸入中」
  $('#message-input').on('input', function () {
    this.style.height = "auto";
    this.style.height = (this.scrollHeight) + "px";
    if (!typingTimer) {
      sendTypingStatus();
    }
  });

  // 重新整理按鈕
  $('#refresh-btn').click(function () {
    location.reload();
  });

  // 清空聊天紀錄按鈕
  $('#clear-btn').click(function () {
    if (confirm("確定要清空所有聊天記錄嗎？")) {
      $.post('/clear_history', function (res) {
        if (res.status === "success") {
          alert("聊天記錄已清空！");
          location.reload();
        } else {
          alert("清空失敗，請稍後再試。");
        }
      });
    }
  });

  // 啟動：載入歷史訊息 + 連線 Socket.IO
  loadHistoryMessages();
  connectSocket();

  // 啟用通知權限
  if (Notification && Notification.permission !== "granted") {
    Notification.requestPermission();
  }

  // =======================================
  // 表情符號選單
  // =======================================
  $('.emoji-btn').click(function () {
    const emojis = ['😊', '😂', '😍', '👍', '❤️', '😉', '🎉', '👋'];
    let emojiMenu = '<div class="emoji-menu p-2 bg-white rounded shadow">';

    emojis.forEach(emoji => {
      emojiMenu += `<span class="emoji-item p-1" style="cursor:pointer;font-size:1.5rem;">${emoji}</span>`;
    });
    emojiMenu += '</div>';

    if ($('.emoji-menu').length === 0) {
      $(this).after(emojiMenu);

      $('.emoji-item').click(function () {
        const emoji = $(this).text();
        $('#message-input').val($('#message-input').val() + emoji);
        $('.emoji-menu').remove();
      });

      $(document).one('click', function (e) {
        if (!$(e.target).hasClass('emoji-item') && !$(e.target).hasClass('emoji-btn')) {
          $('.emoji-menu').remove();
        }
      });
    } else {
      $('.emoji-menu').remove();
    }
  });

  // =======================================
  // 圖片按鈕 → 觸發檔案選擇
  // =======================================
  $('#image-button').on('click', function () {
    $('#image-input').click();
  });

  // 選擇圖片後，上傳到後端
  $('#image-input').on('change', function (e) {
    const file = e.target.files[0];
    if (!file) return;
    uploadImage(file);
    // 避免選同一張檔案不觸發 change
    $(this).val('');
  });
});


// =======================================
// 下面是「全域工具函式」：複製、圖片上傳、拖曳上傳
// =======================================

// 複製一般程式碼區塊內容
function copyCode(button) {
  let codeBlock = button.nextElementSibling;     // 取得 <pre><code>
  let textToCopy = codeBlock.innerText.trim();   // 只取純文字程式碼

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(textToCopy).then(() => {
      button.innerText = "已複製！";
      setTimeout(() => button.innerText = "複製", 2000);
    }).catch(err => {
      console.error("複製失敗:", err);
      fallbackCopy(textToCopy, button);
    });
  } else {
    fallbackCopy(textToCopy, button);
  }
}

// 複製 Mermaid 原始碼（從 data-mermaid-code 取回）
function copyMermaidCode(button) {
  let mermaidContainer = button.closest(".mermaid-container");
  let rawCodeEncoded = mermaidContainer.getAttribute("data-mermaid-code");
  let rawMermaidCode = decodeURIComponent(rawCodeEncoded);

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(rawMermaidCode).then(() => {
      button.innerText = "已複製！";
      setTimeout(() => button.innerText = "複製", 2000);
    }).catch(err => {
      console.error("複製失敗:", err);
      fallbackCopy(rawMermaidCode, button);
    });
  } else {
    fallbackCopy(rawMermaidCode, button);
  }
}

// 備用：舊瀏覽器用的複製方案（execCommand）
function fallbackCopy(text, button) {
  let textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);

  textarea.select();
  try {
    document.execCommand("copy");
    button.innerText = "已複製！";
  } catch (err) {
    console.error("複製失敗:", err);
  } finally {
    document.body.removeChild(textarea);
    setTimeout(() => button.innerText = "複製", 2000);
  }
}

// =======================================
// 上傳圖片：呼叫 /upload_image，拿回 path + url
// =======================================
function uploadImage(file) {
  const formData = new FormData();
  formData.append('file', file);

  isUploadingImage = true; // 上傳開始

  $.ajax({
    url: '/upload_image',
    method: 'POST',
    data: formData,
    processData: false,
    contentType: false,
    success: function (res) {
      if (res.status === 'success' && res.path && res.url) {
        pendingImagePath = res.path;  // 給後端 / LLM 用
        pendingImageUrl  = res.url;   // 給前端顯示用
        console.log('圖片已上傳，將隨下一則訊息送出：', pendingImagePath, pendingImageUrl);
      } else {
        alert('圖片上傳失敗');
      }
    },
    error: function (err) {
      console.error(err);
      alert('圖片上傳時發生錯誤');
    },
    complete: function () {
      isUploadingImage = false; // 上傳結束（成功或失敗都會走這裡）
    }
  });
}

// =======================================
// 拖曳圖片到聊天區上傳
// =======================================
const $chatMessages = $('#chat-messages');

$chatMessages.on('dragover', function (e) {
  e.preventDefault();
  e.originalEvent.dataTransfer.dropEffect = 'copy';
  $(this).addClass('drag-over'); // CSS 可以加個邊框效果
});

$chatMessages.on('dragleave', function (e) {
  e.preventDefault();
  $(this).removeClass('drag-over');
});

$chatMessages.on('drop', function (e) {
  e.preventDefault();
  $(this).removeClass('drag-over');

  const dt = e.originalEvent.dataTransfer;
  if (!dt || !dt.files || !dt.files.length) return;

  const file = dt.files[0];
  if (!file.type.startsWith('image/')) {
    alert('請拖曳圖片檔案');
    return;
  }

  // 和按圖片按鈕選檔共用同一套流程
  uploadImage(file);
});
