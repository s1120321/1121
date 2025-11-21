
     // Mermaid 初始化
     mermaid.initialize({
        startOnLoad: false  // 我們會手動呼叫 mermaid.init
      });
    
    
        $(document).ready(function() {
          
          // 使用者名稱 (可改成更完整的登入機制，這裡純示範)
          let username = sessionStorage.getItem('chat_username');
          if (!username) {
            username = '使用者' + Math.floor(Math.random() * 1000);
            sessionStorage.setItem('chat_username', username);
          }
          
          let socket;
          let isConnected = false;
          
          // 更新連線狀態顯示
          function updateConnectionStatus(status, message) {
            isConnected = status;
            if (status) {
              $('#connection-status').text('已連線').css('background-color', '#d4edda');
              setTimeout(() => {
                $('#connection-status').fadeOut();
              }, 3000);
            } else {
              $('#connection-status').show().text(message || '連線中斷').css('background-color', '#f8d7da');
            }
          }
          
          // 載入歷史訊息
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
                        addMessage(msg.content, msg.username, msg.timestamp, isCurrentUser);
                    });
    
                    // 🔥 **確保 Mermaid 語法轉換** (解決重整後 Mermaid 消失問題)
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
    
          
    
    
    
          // 連接Socket.IO
          function connectSocket() {
            // 連接到Socket.IO服務器
            socket = io();
            
            // 連線建立時
            socket.on('connect', function() {
              updateConnectionStatus(true);
              // 發送加入聊天室事件
              socket.emit('join', {
                username: username,
                timestamp: new Date().toISOString()
              });
            });
            
            // 斷線時
            socket.on('disconnect', function() {
              updateConnectionStatus(false, '連線中斷');
            });
            
            // 連線錯誤
            socket.on('connect_error', function() {
              updateConnectionStatus(false, '連線錯誤');
            });
            
            // 接收加入訊息
            socket.on('user_joined', function(data) {
              addSystemMessage(`${data.username} 加入了聊天`);
            });
            
            // 接收離開訊息
            socket.on('user_left', function(data) {
              addSystemMessage(`${data.username} 離開了聊天`);
            });
            
                          // 🔥 監聽名稱變更事件
          socket.on('user_changed_name', function (data) {
              addSystemMessage(`${data.oldUsername} 更改名稱為 ${data.newUsername}`);
          });
    
    
    // **監聽 `chat_start`，建立 AI 訊息框**
    // 🔥 AI 開始回應時，建立新的 AI 訊息框
    socket.on('chat_start', function(data) {
        let messageId = `msg-ai-${Date.now()}`;  // 生成唯一 ID
    
        let messageHtml = `
            <div id="${messageId}" class="message other-message ai-pending clearfix">
                <div class="user-info"><span class="user-name">${data.username}</span></div>
                <div class="message-content"></div>
                <div class="message-time">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
            </div>
        `;
        $('#chat-messages').append(messageHtml);
        
        // **記錄當前 AI 回應的訊息框 ID**
        socket.currentAiMessageId = messageId;
    
        scrollToBottom();
    });
    
    // 🔥 AI 回應流式更新
    socket.on('chat_stream', function(data) {
        let aiMessageElement = document.getElementById(socket.currentAiMessageId);
    
        // **確保訊息框存在**
        if (!aiMessageElement) return;
    
        let messageContent = aiMessageElement.querySelector(".message-content");
    
        // **即時累積 AI 內容**
        aiMessageElement.dataset.fullText = (aiMessageElement.dataset.fullText || "") + data.content;
    
        // **解析 Markdown 並更新內容**
        messageContent.innerHTML = formatMessageContent(aiMessageElement.dataset.fullText);
    
        // **確保 Highlight.js 正確作用**
        requestAnimationFrame(() => {
            document.querySelectorAll("pre code").forEach((block) => {
                hljs.highlightElement(block);
            });
               // mermaid
        mermaid.init(undefined, ".mermaid");
        });
    
        scrollToBottom();
    });
    
    // 🔥 AI 回應結束後，確保 ID 更新，避免下次覆蓋
    socket.on('chat_message', function(data) {
        if (data.username === "AI Bot") {
            let aiMessageElement = document.getElementById(socket.currentAiMessageId);
            if (aiMessageElement) {
                aiMessageElement.dataset.isComplete = "true";  // **標記為完整**
                aiMessageElement.querySelector(".message-content").innerHTML = formatMessageContent(data.content);
                aiMessageElement.id = `msg-ai-${Date.now()}`; // **變更 ID，避免下次 AI 訊息附加錯誤**
            } else {
                addMessage(data.content, data.username, data.timestamp, false);
            }
        } else {
            addMessage(data.content, data.username, data.timestamp, data.username === username);
        }
    
        scrollToBottom();
    });
    
    
    // ===== 將文字來做Markdown 解析 & Mermaid、Highlight 處理 =====
    function formatMessageContent(content) {
        content = content.trim();
    
        // 1) 用 marked 解析整段 Markdown
        let parsedMarkdown = marked.parse(content);
    
        // 2) 清理 XSS
        let safeHtml = DOMPurify.sanitize(parsedMarkdown);
    
        // 3) 特別處理 ```mermaid 這種區塊
        //    例如 <pre><code class="language-mermaid">...</code></pre>
        //    轉成 <div class="mermaid">...</div>
        safeHtml = safeHtml.replace(
          /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g,
          function (match, mermaidCode) {
            // 解碼 HTML 實體（可能帶 < 符號）
            let decodedCode = mermaidCode
              .replace(/&lt;/g, "<")
              .replace(/&gt;/g, ">")
              .replace(/&amp;/g, "&");
            
            // 回傳 <div class="mermaid"> </div>
            return `<div class="mermaid">\n${decodedCode}\n</div>`;
          }
        );
    
        // 4) 處理其他程式碼高亮 & 複製按鈕
        safeHtml = safeHtml.replace(
          /<pre><code class="language-([\w]+)">([\s\S]*?)<\/code><\/pre>/g,
          function (match, lang, code) {
            // 如果是 mermaid 就不再處理
            if (lang === "mermaid") {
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
    
    
            
            // 接收線上使用者數量更新
            socket.on('user_count', function(data) {
              $('#online-count').text(data.count);
            });
            
            // 接收使用者正在輸入狀態
            socket.on('typing', function(data) {
              if (data.username !== username) {
                showTypingIndicator(data.username);
              }
            });
    
    
          }
          
          // 傳送訊息
          function sendMessage() {
            const messageContent = $('#message-input').val().trim();
            if (messageContent && isConnected) {
              const formattedMessage = formatMessageContent(messageContent, true); // ✅ 轉換 `\n` 為 `<br>`
    
              const messageData = {
                content: messageContent,
                username: username,
                timestamp: new Date().toISOString()
              };
              
              // 發送訊息到服務器
              socket.emit('send_message', messageData);
              
              // 立即顯示自己的訊息
              addMessage(messageContent, username, messageData.timestamp, true);
              
              // 清空輸入框
              $('#message-input').val('');
              
              // 發送後立即滾動到底部
              scrollToBottom();
            }
          }
          
          // 🔥 讓使用者可以更改名稱
    $('#change-name-btn').click(function () {
        let newUsername = prompt("請輸入您的新名稱：", username);
        
        if (newUsername && newUsername.trim() !== "" && newUsername !== username) {
            let oldUsername = username;
            username = newUsername.trim();
            sessionStorage.setItem('chat_username', username);  // 存入 sessionStorage
    
            // **告知後端，使用者更改了名稱**
            socket.emit('change_username', {
                oldUsername: oldUsername,
                newUsername: username
            });
    
       
        }
    });
    
         // ===== 加入聊天訊息（左或右） =====
        function addMessage(content, sender, timestamp, isCurrentUser) {
        const formattedContent = formatMessageContent(content, isCurrentUser);
        const time = new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    
        const messageHtml = `
            <div class="message ${isCurrentUser ? 'user-message' : 'other-message'} clearfix">
                ${!isCurrentUser ? `<div class="user-info"><span class="user-name">${sender}</span></div>` : ''}
                <div class="message-content">${formattedContent}</div>
                <div class="message-time">${time}</div>
            </div>
        `;
    
        $('#chat-messages').append(messageHtml);
    
        // // **🔥 觸發 Highlight.js 讓程式碼區塊高亮**
           requestAnimationFrame(() => {
            document.querySelectorAll("pre code").forEach((block) => {
                hljs.highlightElement(block);
            });
    
            mermaid.init(undefined, ".mermaid"); // 🔥 解析 Mermaid 語法
        });
        
    
        scrollToBottom();
    }
    
    
          // 顯示用戶正在輸入的指示器
          function showTypingIndicator(typingUsername) {
            const typingClass = `typing-${typingUsername.replace(/\s+/g, '-')}`;
            
            // 如果已存在，就重置倒數計時
            if ($(`.${typingClass}`).length > 0) {
              clearTimeout($(`.${typingClass}`).data('timer'));
              const timer = setTimeout(() => {
                $(`.${typingClass}`).fadeOut(function() { $(this).remove(); });
              }, 3000);
              $(`.${typingClass}`).data('timer', timer);
              return;
            }
            
            const typingHtml = `
              <div class="${typingClass} typing-indicator">
                ${typingUsername} 正在輸入...
              </div>
            `;
            
            $('#chat-messages').append(typingHtml);
            
            // 3秒後自動移除
            const timer = setTimeout(() => {
              $(`.${typingClass}`).fadeOut(function() { $(this).remove(); });
            }, 3000);
            $(`.${typingClass}`).data('timer', timer);
            
            scrollToBottom();
          }
    
    
    
    function formatMessageContent(content, isUserInput = false) {
        // 去除頭尾空白
        content = content.trim();
    
        // 用 marked 解析整段 Markdown
        let parsedMarkdown = marked.parse(content);
    
        // 如果使用者輸入，才將一般文字的 \n 轉為 <br>
        // 但我們要避免破壞 <pre><code> 內容
        if (isUserInput) {
            // 先把整個 Markdown 解析後，再處理其他文本
            // 稍後我們還會特別處理 Mermaid 區塊
            parsedMarkdown = parsedMarkdown.replace(/\n(?!$)/g, "<br>");
        }
    
        // 使用 DOMPurify 清理 XSS
        let safeHtml = DOMPurify.sanitize(parsedMarkdown);
    
        // 將 <pre><code class="language-mermaid">...</code></pre> 轉成 .mermaid-container
        // 並加上 data-mermaid-code 來保存原始碼（含換行）
        safeHtml = safeHtml.replace(
            /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g,
            function (match, mermaidCode) {
                // 解碼: 把 &lt; &gt; &amp; 還原成 < > &
                let decodedCode = mermaidCode
                    .replace(/&lt;/g, "<")
                    .replace(/&gt;/g, ">")
                    .replace(/&amp;/g, "&");
    
                // 將最原始碼encode存在 data-mermaid-code
                let encoded = encodeURIComponent(decodedCode);
    
                return `
                <div class="mermaid-container" data-mermaid-code="${encoded}">
                    <button class="copy-btn" onclick="copyMermaidCode(this)">複製</button>
                    <pre class="mermaid">${decodedCode}</pre>
                </div>
                `;
            }
        );
    
        // 處理其他程式碼高亮 & 複製按鈕
        // 例如 <pre><code class="language-javascript">...</code></pre>
        safeHtml = safeHtml.replace(
          /<pre><code class="language-([\w]+)">([\s\S]*?)<\/code><\/pre>/g,
          function (match, lang, code) {
            if (lang === "mermaid") {
                // 已在上面處理，不再處理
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
    
    
    
    
    
    
          // 瀏覽器通知
          function notifyNewMessage(sender, message) {
            if (Notification && Notification.permission === "granted") {
              const notification = new Notification("新訊息", {
                body: `${sender}: ${message}`,
                icon: "/api/placeholder/32/32"
              });
              
              notification.onclick = function() {
                window.focus();
                this.close();
              };
              
              setTimeout(() => notification.close(), 5000);
            } else if (Notification && Notification.permission !== "denied") {
              Notification.requestPermission();
            }
          }
          
          // 系統訊息（置中顯示）
          function addSystemMessage(content) {
            const messageHtml = `<div class="connection-status">${content}</div>`;
            $('#chat-messages').append(messageHtml);
            scrollToBottom();
          }
          
          // 滾動到最下方
          function scrollToBottom() {
            const chatMessages = document.getElementById('chat-messages');
            chatMessages.scrollTop = chatMessages.scrollHeight;
          }
          
          // 發送使用者正在輸入狀態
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
          
          // 監聽
          $('#send-button').click(sendMessage);
    
          // 🔍 檢測是否為手機裝置
    function isMobileDevice() {
        return /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
    }
         // 🔥 監聽 Enter 事件
    $('#message-input').on('keydown', function(e) {
        if (e.key === "Enter") {  
            if (isMobileDevice()) {
                // 📱 手機用戶：Enter 只換行，不送出
                e.preventDefault();
                
                let cursorPos = this.selectionStart;
                let text = $(this).val();
                
                // 在游標處插入換行符號
                let newText = text.substring(0, cursorPos) + "\n" + text.substring(cursorPos);
                $(this).val(newText);
    
                // 重新調整游標位置，確保游標不會跳到最底部
                this.selectionStart = this.selectionEnd = cursorPos + 1;
            } 
            else {
                // 💻 電腦用戶
                if (e.shiftKey) {
                    // **Shift + Enter 換行**
                    e.preventDefault();
                    
                    let cursorPos = this.selectionStart;
                    let text = $(this).val();
                    
                    // 在游標處插入換行符號
                    let newText = text.substring(0, cursorPos) + "\n" + text.substring(cursorPos);
                    $(this).val(newText);
    
                    // 重新設置游標位置
                    this.selectionStart = this.selectionEnd = cursorPos + 1;
                } else {
                    // **Enter 送出訊息**
                    e.preventDefault();
                    sendMessage();
                }
            }
        }
    });
    
          // 輸入中
          $('#message-input').on('input', function() {
            this.style.height = "auto";  // 先自動縮小
            this.style.height = (this.scrollHeight) + "px";  // 設定新的高度
            if (!typingTimer) {
              sendTypingStatus();
            }
          });
          // 刷新按鈕
          $('#refresh-btn').click(function() {
            location.reload();
          });
    
          // **清空聊天紀錄**按鈕
          $('#clear-btn').click(function() {
            if (confirm("確定要清空所有聊天記錄嗎？")) {
              // 用 AJAX POST 呼叫後端 /clear_history
              $.post('/clear_history', function(res) {
                if (res.status === "success") {
                  alert("聊天記錄已清空！");
                  location.reload();
                } else {
                  alert("清空失敗，請稍後再試。");
                }
              });
            }
          });
          
          // 初始化
          loadHistoryMessages();
          connectSocket();
          // 啟用通知
          if (Notification && Notification.permission !== "granted") {
            Notification.requestPermission();
          }
          
          // 簡易表情功能
          $('.emoji-btn').click(function() {
            // 簡單的表情清單
            const emojis = ['😊', '😂', '😍', '👍', '❤️', '😉', '🎉', '👋'];
            let emojiMenu = '<div class="emoji-menu p-2 bg-white rounded shadow">';
            
            emojis.forEach(emoji => {
              emojiMenu += `<span class="emoji-item p-1" style="cursor:pointer;font-size:1.5rem;">${emoji}</span>`;
            });
            emojiMenu += '</div>';
            
            // 顯示/隱藏表情選單
            if ($('.emoji-menu').length === 0) {
              $(this).after(emojiMenu);
              
              // 點擊表情
              $('.emoji-item').click(function() {
                const emoji = $(this).text();
                $('#message-input').val($('#message-input').val() + emoji);
                $('.emoji-menu').remove();
              });
              
              // 點擊其他地方關閉選單
              $(document).one('click', function(e) {
                if (!$(e.target).hasClass('emoji-item') && !$(e.target).hasClass('emoji-btn')) {
                  $('.emoji-menu').remove();
                }
              });
            } else {
              $('.emoji-menu').remove();
            }
          });
      
        });
    
        function copyCode(button) {
        let codeBlock = button.nextElementSibling;  // 取得 `<pre><code>` 區塊
        let textToCopy = codeBlock.innerText.trim();  // 取得程式碼，去掉多餘空格
    
        // ✅ 優先使用 `navigator.clipboard`（新 API）
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(textToCopy).then(() => {
                button.innerText = "已複製！";
                setTimeout(() => button.innerText = "複製", 2000);
            }).catch(err => {
                console.error("複製失敗:", err);
                fallbackCopy(textToCopy, button);  // ⬇️ 使用舊方法備用
            });
        } else {
            fallbackCopy(textToCopy, button);  // ⬇️ 使用舊方法備用
        }
    }
    
    // 🔥 **舊版瀏覽器的備用方案**
    function fallbackCopy(text, button) {
        let textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
    
        textarea.select();
        document.execCommand("copy");  // 🔥 傳統 `execCommand('copy')`
        document.body.removeChild(textarea);
    
        button.innerText = "已複製！";
        setTimeout(() => button.innerText = "複製", 2000);
    }
    
    function copyMermaidCode(button) {
        // 找到外層 .mermaid-container
        let mermaidContainer = button.closest(".mermaid-container");
        let rawCodeEncoded = mermaidContainer.getAttribute("data-mermaid-code");
    
        // decode 回原始碼（含換行）
        let rawMermaidCode = decodeURIComponent(rawCodeEncoded);
    
        // 優先使用 Clipboard API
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
    
    
    // 🔥 傳統的 execCommand 複製方法（舊版瀏覽器的備用方案）
    function fallbackCopy(text, button) {
        let textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
    
        textarea.select();
        try {
            document.execCommand("copy");  // 使用 execCommand 複製
            button.innerText = "已複製！";
        } catch (err) {
            console.error("複製失敗:", err);
        } finally {
            document.body.removeChild(textarea);
            setTimeout(() => button.innerText = "複製", 2000);
        }
    }
    