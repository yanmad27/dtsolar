/** Failure of a GitHub call. `message` never contains a credential or a response body. */
export class GithubError extends Error {
  /** True when GitHub answered an API call (not the token mint), so a 401 means the installation token went bad. */
  fromApiCall = false;
  constructor(readonly status: number, message: string, readonly retryAt?: Date, readonly rateLimited = false) { super(message); this.name = 'GithubError'; }
}
