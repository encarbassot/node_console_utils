export function requestTryCatch(controller) {
  return async (req, res, next) => {
    try {
      // Custom res.sendBad injector
      if (!res.sendBad) {
        res.sendBad = (errorData, additionalPayload = {}) => {
          const code = errorData?.code || 400;
          return res.status(code).json({
            success: false,
            error: errorData?.message || "An unknown error occurred",
            ...additionalPayload
          });
        };
      }

      const result = await controller(req, res, next);

      // If controller automatically returns data instead of handling res, format auto-response
      if (result !== undefined && !res.headersSent) {
        res.json({ success: true, data: result });
      }

    } catch (err) {
      console.log("[ElioApi Route Error]:", err);
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: "Internal Server Error" });
      }
    }
  };
}
