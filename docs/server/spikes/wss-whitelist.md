# Spike：wss 合法域名 / 证书 / 白名单（阶段 0）

> 对应早期技术方案 §15。小程序 `wx.connectSocket` 要求 wss 域名在「request 合法域名」白名单里，且证书必须 HTTPS（wss）。

## 需配置项

| 项            | 值                               | 说明                                   |
| ------------- | -------------------------------- | -------------------------------------- |
| **REST 域名** | `https://your-domain.com/api`    | 加进小程序后台「request 合法域名」     |
| **WS 域名**   | `wss://your-domain.com/ws`       | 加进小程序后台「socket 合法域名」      |
| **下载域名**  | `https://your-domain.com/public` | 二维码图片下载（`wxacode` 返回的 URL） |
| **证书**      | Let's Encrypt / 阿里云 / 腾讯云  | 必须 HTTPS 证书，wss 走 TLS            |

## 开发期绕过

- 微信开发者工具勾选「不校验合法域名」（`project.config.json → setting.urlCheck: false`）
- 真机体验版**必须**配合法域名，开发工具勾选无效
- 真机调试模式（DevTools 远程调试）也需配域名

## 生产部署清单

1. **域名解析**：`your-domain.com` → 云主机 IP
2. **HTTPS 证书**：Let's Encrypt（`certbot`）或云服务商免费证书
3. **Nginx 反代**：
   ```nginx
   server {
     listen 443 ssl;
     server_name your-domain.com;
     ssl_certificate /etc/letsencrypt/live/your-domain.com/fullchain.pem;
     ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;

     location /api/ {
       proxy_pass http://127.0.0.1:3000;
       proxy_set_header Host $host;
     }

     location /ws {
       proxy_pass http://127.0.0.1:3000;
       proxy_http_version 1.1;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_set_header Host $host;
       proxy_read_timeout 300s;  # 长连接
     }

     location /public/ {
       proxy_pass http://127.0.0.1:3000;
     }
   }
   ```
4. **小程序后台**：
   - 开发管理 → 开发设置 → 服务器域名
   - request 合法域名：`https://your-domain.com`
   - socket 合法域名：`wss://your-domain.com`（注意 wss 前缀）
   - downloadFile 合法域名：`https://your-domain.com`

## 阻塞项

| 项               | 阻塞？ | 说明                                 |
| ---------------- | ------ | ------------------------------------ |
| 域名 + 证书      | **是** | 真机 WS 必须配，开发工具可绕过       |
| 小程序后台白名单 | **是** | 真机必须配                           |
| Nginx wss 反代   | **是** | 长连接需 `proxy_read_timeout` 足够大 |
| 云主机安全组     | **是** | 开放 443                             |

## 需你提供

1. 域名（或告诉我用哪个云服务商的免费二级域名）
2. 云主机 IP / 容器部署方式
3. 小程序 appid（配合法域名需要）

**不阻塞代码开发**，阻塞真机联调。
