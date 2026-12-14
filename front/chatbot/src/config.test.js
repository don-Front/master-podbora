import { djangoApiBase, podborApi } from './config';

test('podborApi points at master-turbo-podbor', () => {
  expect(podborApi('/estimate-price')).toBe(
    'https://master-turbo-podbor.ru/api/estimate-price',
  );
  expect(podborApi('qmax-hint')).toBe(
    'https://master-turbo-podbor.ru/api/qmax-hint',
  );
});

test('djangoApiBase uses proxy in dev and local django otherwise', () => {
  const previousEnv = process.env.NODE_ENV;
  const previousProxy = process.env.REACT_APP_USE_API_PROXY;
  const previousApi = process.env.REACT_APP_API_URL;
  try {
    process.env.NODE_ENV = 'development';
    process.env.REACT_APP_USE_API_PROXY = 'true';
    delete process.env.REACT_APP_API_URL;
    expect(djangoApiBase()).toBe('/api');

    process.env.REACT_APP_USE_API_PROXY = '';
    expect(djangoApiBase()).toBe('http://127.0.0.1:8002/api');
  } finally {
    process.env.NODE_ENV = previousEnv;
    process.env.REACT_APP_USE_API_PROXY = previousProxy;
    if (previousApi === undefined) {
      delete process.env.REACT_APP_API_URL;
    } else {
      process.env.REACT_APP_API_URL = previousApi;
    }
  }
});
