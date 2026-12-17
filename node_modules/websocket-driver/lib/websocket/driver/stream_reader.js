'use strict';

var Buffer = require('safe-buffer').Buffer;

var StreamReader = function() {
  this._queue     = [];
  this._queueSize = 0;
  this._offset    = 0;
};

StreamReader.prototype.getSize = function() {
  return this._queueSize;
};

StreamReader.prototype.put = function(buffer) {
  if (!buffer || buffer.length === 0) return;
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  this._queue.push(buffer);
  this._queueSize += buffer.length;
};

StreamReader.prototype.read = function(length) {
  if (length > this._queueSize) return null;
  var output = Buffer.alloc(length);
  this._readInto(output);
  return output;
};

StreamReader.prototype._readInto = function(output) {
  var length  = output.length,
      remain  = length,
      dropped = 0,
      buffer, n;

  for (var i = 0; i < this._queue.length; i++) {
    if (remain === 0) break;

    buffer = this._queue[i];
    n = Math.min(remain, buffer.length - this._offset);

    buffer.copy(output, length - remain, this._offset, this._offset + n);

    remain -= n;
    this._offset += n;

    if (this._offset === buffer.length) {
      this._offset = 0;
      dropped += 1;
    }
  }

  this._queue.splice(0, dropped);
  this._queueSize -= length;
};

StreamReader.prototype.eachByte = function(callback, context) {
  var buffer, n, index;

  while (this._queue.length > 0) {
    buffer = this._queue[0];
    n = buffer.length;

    while (this._offset < n) {
      index = this._offset;
      this._offset += 1;
      callback.call(context, buffer[index]);
    }
    this._offset = 0;
    this._queue.shift();
  }
};

module.exports = StreamReader;
