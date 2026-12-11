export const fail = (status: number, message: string) => new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** 한글 파일 이름 내려받기(ASCII 대체 이름 포함) */
export const attachment = (body: Uint8Array<ArrayBuffer>, ascii: string, name: string) => new Response(body, {
  headers: {
    "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "content-disposition": `attachment; filename="${ascii}.xlsx"; filename*=UTF-8''${encodeURIComponent(name.replace(/[\\/:*?"<>|]/g, "_")).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}.xlsx`,
    "cache-control": "no-store",
  },
});
