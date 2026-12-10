/**
 * 화면이 데이터를 가져오는 유일한 입구입니다.
 * config.js 의 DATA_MODE 에 따라 테스트 데이터 또는 실제 데이터를 돌려줍니다.
 */
import { DATA_MODE } from '../config.js';
import { mockDataSource } from './mock/mockDataSource.js';
import { realDataSource } from './real/realDataSource.js';

const sources = { mock: mockDataSource, real: realDataSource };

export const dataSource = sources[DATA_MODE] ?? mockDataSource;

export const isSampleData = dataSource.meta.mode !== 'real';
