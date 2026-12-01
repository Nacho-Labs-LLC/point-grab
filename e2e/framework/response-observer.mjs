/** Own response reads until teardown; never start reads while the context closes. */
export function observeResponses(page, observe, accepts = () => true) {
  const pending = [];
  const listener = request => {
    if (!accepts(request)) return;
    // Attach a rejection handler immediately: teardown must report errors, not
    // leak an unhandled rejection into another test while its body is running.
    pending.push(Promise.resolve().then(async () => {
      const response = await request.response();
      if (!response) throw new Error(`No response for observed request: ${request.url()}`);
      await observe(response);
    }).then(
      () => ({ ok: true }), error => ({ ok: false, error }),
    ));
  };
  page.on('request', listener);
  const drain = async () => {
    const outcomes = await Promise.all(pending);
    const errors = outcomes.filter(result => !result.ok).map(result => result.error);
    if (errors.length) throw new AggregateError(errors, 'Response observation failed');
  };
  // In-test checkpoints must not detach: later product actions can still POST.
  return Object.assign(async () => {
    page.off('request', listener);
    await drain();
  }, { drain });
}
