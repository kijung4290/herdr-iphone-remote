// live-control.ps1 흉내: 200x100 화면 한 장을 보내고, 받은 명령을 표준 오류로 되돌려 준다
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/APn+v//Z', 'base64');
function out(b) { const n = Buffer.alloc(4); n.writeUInt32LE(b.length); process.stdout.write(Buffer.concat([n, b])); }
out(Buffer.from('\u0002{"screens":2,"screen":0}'));
const h = Buffer.alloc(22);
h[0] = 1; h.writeUInt16LE(200, 1); h.writeUInt16LE(100, 3); h.writeInt16LE(50, 5); h.writeInt16LE(50, 7); h[9] = 1;
h.writeUInt16LE(1, 14); h.writeUInt16LE(1, 16); h.writeUInt32LE(jpeg.length, 18);
out(Buffer.concat([h, jpeg]));
if (process.env.FAKE_BLOCK) out(Buffer.from('\u0002{"barred":"TEWeb"}'));
// 커서를 옮기라는 명령을 받으면 새 자리를 알려 준다 (바뀐 그림은 없음)
let cx = 50, cy = 50;
function cursor(x, y) { cx = Math.max(0, Math.min(199, Math.round(x))); cy = Math.max(0, Math.min(99, Math.round(y))); const f = Buffer.alloc(10); f[0] = 1; f.writeUInt16LE(200, 1); f.writeUInt16LE(100, 3); f.writeInt16LE(cx, 5); f.writeInt16LE(cy, 7); out(f); }
let rest = '';
process.stdin.on('data', d => {
  const lines = (rest + d).split('\n');
  rest = lines.pop();
  lines.forEach(line => {
    process.stderr.write(line + '\n');
    if (process.env.FAKE_BLOCK && line.startsWith('m ')) out(Buffer.from('\u0002{"blocked":true}'));
    const [kind, a, b] = line.split(' ');
    if (!process.env.FAKE_BLOCK && kind === 'm') cursor(a / 65535 * 200, b / 65535 * 100);
    if (!process.env.FAKE_BLOCK && kind === 'r') cursor(cx + +a, cy + +b);
    if (line === 'k 145 0 1') out(Buffer.from('\u0002{"barred":""}')); // 시험용: 막힘이 풀림
    if (line.startsWith('s ')) out(Buffer.from('\u0002{"screens":2,"screen":' + line[2] + '}'));
  });
});
process.stdin.on('end', () => { process.stderr.write('released\n'); process.exit(0); });
