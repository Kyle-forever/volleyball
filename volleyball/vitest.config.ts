import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    // 线程池在受限环境（无管道权限）里也能跑；关闭文件级并发保证结果稳定。
    pool: 'threads',
    fileParallelism: false,
    coverage: {
      include: ['src/domain/**/*.ts'],
    },
  },
});
