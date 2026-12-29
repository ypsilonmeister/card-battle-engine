// Reusable, serverless, manual WebRTC signaling. No STUN/TURN/remote services.
// The invitation contains local ICE information: share only with your opponent.
(function (global) {
  'use strict';
  const PREFIX = 'CB-LAN1.';
  const MAX = 65536;
  function encode(desc) {
    return PREFIX + btoa(JSON.stringify({ type: desc.type, sdp: desc.sdp }));
  }
  function decode(code, type) {
    const str = String(code).trim();
    if (str.length > MAX || !str.startsWith(PREFIX)) throw new Error('接続コードを確認してください。');
    let d;
    try { d = JSON.parse(atob(str.slice(PREFIX.length))); } catch { throw new Error('接続コードを確認してください。'); }
    if (!d || d.type !== type || typeof d.sdp !== 'string' || d.sdp.length > MAX) throw new Error('コードの種類が違います。');
    return { type: d.type, sdp: d.sdp };
  }
  function gather(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve, reject) => {
      const done = () => {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', done); resolve();
      };
      const timer = setTimeout(() => {
        pc.removeEventListener('icegatheringstatechange', done);
        reject(new Error('接続情報を取得できませんでした。もう一度お試しください。'));
      }, 12000);
      pc.addEventListener('icegatheringstatechange', done);
      done();
    });
  }
  function create({ onOpen, onMessage, onClose }) {
    const pc = new RTCPeerConnection({ iceServers: [] });
    let dc = null, closed = false, opened = false, disconnectTimer = null;
    function close(reason = '接続を終了しました。') {
      if (closed) return;
      closed = true;
      clearTimeout(disconnectTimer);
      try { dc?.close(); } catch {}
      pc.close();
      onClose(reason);
    }
    function bind(channel) {
      if (dc || channel.label !== 'card-battle-v1') { channel.close(); return; }
      dc = channel;
      dc.onopen = () => { if (!closed && !opened) { opened = true; onOpen(); } };
      dc.onclose = () => close('相手との接続が切れました。');
      dc.onerror = () => close('通信エラーで対戦を終了しました。');
      dc.onmessage = e => {
        if (closed || typeof e.data !== 'string' || e.data.length > MAX) { close('無効な通信を受信しました。'); return; }
        try { onMessage(JSON.parse(e.data)); } catch { close('無効な通信を受信しました。'); }
      };
    }
    pc.ondatachannel = e => bind(e.channel);
    pc.onconnectionstatechange = () => {
      clearTimeout(disconnectTimer);
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') close('通信が切断されました。');
      if (pc.connectionState === 'disconnected') disconnectTimer = setTimeout(() => close('通信が切断されました。'), 5000);
    };
    return Object.freeze({
      async offer() {
        bind(pc.createDataChannel('card-battle-v1', { ordered: true }));
        await pc.setLocalDescription(await pc.createOffer()); await gather(pc);
        if (closed) throw new Error('接続を終了しました。');
        return encode(pc.localDescription);
      },
      async answer(code) {
        await pc.setRemoteDescription(decode(code, 'offer'));
        await pc.setLocalDescription(await pc.createAnswer()); await gather(pc);
        if (closed) throw new Error('接続を終了しました。');
        return encode(pc.localDescription);
      },
      async accept(code) { await pc.setRemoteDescription(decode(code, 'answer')); },
      send(message) {
        if (closed || !dc || dc.readyState !== 'open') return false;
        const wire = JSON.stringify(message);
        if (wire.length > MAX || dc.bufferedAmount > MAX * 4) { close('通信量の上限を超えました。'); return false; }
        try { dc.send(wire); return true; } catch { close('送信できませんでした。'); return false; }
      },
      close,
    });
  }
  const api = { create, encode, decode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.CardBattleLanPeer = api;
})(typeof window !== 'undefined' ? window : globalThis);
