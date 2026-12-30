// pdf.js needs these two. Browsers before Chrome 119, Safari 17.4 and Firefox 122 do not have them.
// vite.config.ts also writes this file in front of the pdf.js workers.
Promise.withResolvers ??= function () {
  let resolve;
  let reject;
  const promise = new this((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
ArrayBuffer.prototype.transferToFixedLength ??= function (length) {
  return this.slice(0, length);
};
