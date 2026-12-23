import queryString from 'query-string';
try {
  console.log(queryString.stringifyUrl({ url: 'https://a.b:port/x', fragmentIdentifier: 'top' }));
} catch (error) {
  console.log(String(error));
}
