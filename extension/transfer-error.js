'use strict';

// 사용자에게 그대로 보여 줘도 되는 전송 오류
class TransferError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

module.exports = { TransferError };
