// Lightweight mock for Node.js stream module to satisfy static bundler checks in React Native
class MockStream {}
class MockWritable extends MockStream {}
class MockReadable extends MockStream {}
class MockTransform extends MockStream {}
class MockPassThrough extends MockStream {}

module.exports = {
  Stream: MockStream,
  Writable: MockWritable,
  Readable: MockReadable,
  Transform: MockTransform,
  PassThrough: MockPassThrough,
  finished: (stream, callback) => {
    if (typeof callback === 'function') callback();
  },
};
