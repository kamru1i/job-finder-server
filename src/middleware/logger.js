export function requestLogger(req, res, next) {
  if (process.env.NODE_ENV === "test") {
    return next();
  }
  const start = Date.now();
  res.on("finish", () => {
    const durationMs = Date.now() - start;
    console.log(
      JSON.stringify({
        method: req.method,
        path: req.originalUrl || req.path,
        status: res.statusCode,
        durationMs,
      })
    );
  });
  return next();
}
