import QRCode from "qrcode";
import { getWechatCode } from "../../../../lib/wechat-codes";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};

function page(message: string, status: number, showCode = false) {
  const graphic = showCode ? '<img width="256" height="256" src="?image=1" alt="微信群二维码">' : "";
  const help = showCode ? '<p class="help">若长按无反应，可截图后用微信扫一扫从相册识别。</p>' : "";
  return new Response(`<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>加入微信群</title><style>
body{margin:0;padding:24px;background:#f6f7f7;color:#202526;font:16px/1.65 system-ui,sans-serif}
main{max-width:400px;margin:8vh auto;padding:24px;text-align:center;background:white;border-radius:16px}
h1{font-size:24px;margin:0 0 12px}img{display:block;max-width:100%;height:auto;margin:12px auto}
p{margin:0;color:#41494a}.help{margin-top:12px;font-size:14px}
</style></head>
<body><main><h1>加入微信群</h1>${graphic}<p>${message}</p>${help}</main></body></html>`, {
    status,
    headers: {
      ...headers,
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const code = await getWechatCode(id);
    if (!code) return page("这个活码不存在。", 404);
    if (!code.active) return page("这个活码已暂停，请联系发布者。", 410);
    if (code.expires && Date.now() >= Date.parse(code.expires)) {
      return page("入群邀请已过期，请联系发布者更新群码。", 410);
    }
    if (new URL(request.url).searchParams.get("image") === "1") {
      const image = await QRCode.toBuffer(code.invite, { width: 512, margin: 4 });
      return new Response(new Uint8Array(image), {
        headers: { ...headers, "Content-Type": "image/png" },
      });
    }
    return page("请在微信里长按二维码，识别后按提示加入群聊。", 200, true);
  } catch {
    return page("活动入口暂时不可用，请稍后再试。", 503);
  }
}
