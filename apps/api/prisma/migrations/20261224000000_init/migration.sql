-- CreateTable
CREATE TABLE `base_trade_calendar` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `previous` DATE NULL COMMENT '前一交易日',

    PRIMARY KEY (`trade_date`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='交易日历';

-- CreateTable
CREATE TABLE `base_stock` (
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `name` VARCHAR(191) NOT NULL COMMENT '股票名称',
    `list_date` DATE NOT NULL COMMENT '上市日期',
    `delist_date` DATE NULL COMMENT '退市日期',
    `status` VARCHAR(16) NOT NULL COMMENT '上市状态',

    PRIMARY KEY (`ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='沪深股票';

-- CreateTable
CREATE TABLE `base_stock_name_history` (
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `name` VARCHAR(191) NOT NULL COMMENT '历史名称',
    `start_date` DATE NOT NULL COMMENT '开始日期',
    `end_date` DATE NULL COMMENT '结束日期',

    PRIMARY KEY (`ts_code`, `start_date`, `name`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='股票更名区间';

-- CreateTable
CREATE TABLE `base_index` (
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `name` VARCHAR(191) NOT NULL COMMENT '指数名称',

    PRIMARY KEY (`ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='指数信息';

-- CreateTable
CREATE TABLE `base_etf` (
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `name` VARCHAR(191) NOT NULL COMMENT '基金名称',
    `type` VARCHAR(32) NOT NULL COMMENT '基金类型',
    `list_date` DATE NULL COMMENT '上市日期',
    `delist_date` DATE NULL COMMENT '退市日期',

    PRIMARY KEY (`ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='场内基金';

-- CreateTable
CREATE TABLE `raw_stock_daily` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `close` DECIMAL(28, 10) NOT NULL COMMENT '收盘价',
    `prev` DECIMAL(28, 10) NOT NULL COMMENT '昨收价',
    `open` DECIMAL(28, 10) NOT NULL COMMENT '开盘元',
    `high` DECIMAL(28, 10) NOT NULL COMMENT '最高元',
    `low` DECIMAL(28, 10) NOT NULL COMMENT '最低元',
    `amount` DECIMAL(28, 10) NULL COMMENT '成交额亿元',

    INDEX `raw_stock_daily_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='股票日线';

-- CreateTable
CREATE TABLE `raw_stock_daily_basic` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `market_cap` DECIMAL(28, 10) NULL COMMENT '总市值亿元',
    `pe` DECIMAL(28, 10) NULL COMMENT '滚动市盈率倍',
    `turnover` DECIMAL(28, 10) NULL COMMENT '换手率百分数',

    INDEX `raw_stock_daily_basic_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='每日基本面';

-- CreateTable
CREATE TABLE `raw_stock_adj_factor` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `factor` DECIMAL(28, 10) NOT NULL COMMENT '复权因子',

    INDEX `raw_stock_adj_factor_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='复权因子';

-- CreateTable
CREATE TABLE `raw_stock_limit` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `upper` DECIMAL(28, 10) NULL COMMENT '涨停元',
    `lower` DECIMAL(28, 10) NULL COMMENT '跌停元',

    INDEX `raw_stock_limit_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='涨跌停价格';

-- CreateTable
CREATE TABLE `raw_stock_suspend` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `kind` VARCHAR(16) NOT NULL COMMENT '停牌类型',

    INDEX `raw_stock_suspend_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='已确认停牌';

-- CreateTable
CREATE TABLE `raw_index_daily` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `close` DECIMAL(28, 10) NOT NULL COMMENT '收盘价',
    `prev` DECIMAL(28, 10) NOT NULL COMMENT '昨收价',

    INDEX `raw_index_daily_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='指数日线';

-- CreateTable
CREATE TABLE `raw_index_daily_basic` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `market_cap` DECIMAL(28, 10) NULL COMMENT '总市值亿元',
    `pe` DECIMAL(28, 10) NULL COMMENT '滚动市盈率倍',

    INDEX `raw_index_daily_basic_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='指数估值';

-- CreateTable
CREATE TABLE `raw_market_turnover` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `exchange` VARCHAR(16) NOT NULL COMMENT '交易所',
    `amount` DECIMAL(28, 10) NULL COMMENT '成交额亿元',
    `source` VARCHAR(32) NOT NULL COMMENT '数据源',

    PRIMARY KEY (`trade_date`, `exchange`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='成交额';

-- CreateTable
CREATE TABLE `raw_margin` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `exchange` VARCHAR(16) NOT NULL COMMENT '交易所',
    `balance` DECIMAL(28, 10) NOT NULL COMMENT '余额亿元',
    `buy` DECIMAL(28, 10) NOT NULL COMMENT '买入亿元',
    `repay` DECIMAL(28, 10) NOT NULL COMMENT '偿还亿元',

    PRIMARY KEY (`trade_date`, `exchange`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='融资数据';

-- CreateTable
CREATE TABLE `raw_etf_share` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `shares` DECIMAL(28, 10) NOT NULL COMMENT '份额亿份',

    INDEX `raw_etf_share_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='基金份额';

-- CreateTable
CREATE TABLE `raw_etf_nav` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `nav` DECIMAL(28, 10) NOT NULL COMMENT '单位净值元',

    INDEX `raw_etf_nav_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='基金净值';

-- CreateTable
CREATE TABLE `calc_market_summary` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `total` INTEGER NOT NULL COMMENT '有效样本',
    `up` INTEGER NOT NULL COMMENT '上涨数',
    `down` INTEGER NOT NULL COMMENT '下跌数',
    `flat` INTEGER NOT NULL COMMENT '平盘数',
    `limit_up` INTEGER NOT NULL COMMENT '涨停数',
    `limit_down` INTEGER NOT NULL COMMENT '跌停数',

    PRIMARY KEY (`trade_date`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='市场概览';

-- CreateTable
CREATE TABLE `calc_market_distribution` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `bucket` INTEGER NOT NULL COMMENT '区间编号',
    `label` VARCHAR(32) NOT NULL COMMENT '区间百分数',
    `count` INTEGER NOT NULL COMMENT '家数',

    PRIMARY KEY (`trade_date`, `bucket`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='涨跌幅分布';

-- CreateTable
CREATE TABLE `calc_market_earnings` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `count` INTEGER NOT NULL COMMENT '样本数',
    `median` DECIMAL(28, 10) NULL COMMENT '中位涨幅百分数',
    `gap` DECIMAL(28, 10) NULL COMMENT '体感差百分点',

    PRIMARY KEY (`trade_date`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='市场赚钱效应';

-- CreateTable
CREATE TABLE `calc_market_breadth` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `net_advance` INTEGER NOT NULL COMMENT '净上涨家数',

    PRIMARY KEY (`trade_date`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='市场宽度';

-- CreateTable
CREATE TABLE `calc_market_sentiment` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `kind` VARCHAR(16) NOT NULL COMMENT '情绪类型',
    `score` INTEGER NULL COMMENT '分数',
    `grade` VARCHAR(16) NULL COMMENT '等级',
    `raw1` DECIMAL(28, 10) NULL COMMENT '分项一',
    `raw2` DECIMAL(28, 10) NULL COMMENT '分项二',
    `raw3` DECIMAL(28, 10) NULL COMMENT '分项三',
    `rank1` DECIMAL(28, 10) NULL COMMENT '分位一',
    `rank2` DECIMAL(28, 10) NULL COMMENT '分位二',
    `rank3` DECIMAL(28, 10) NULL COMMENT '分位三',

    PRIMARY KEY (`trade_date`, `kind`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='情绪温度';

-- CreateTable
CREATE TABLE `calc_market_trend` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `period` INTEGER NOT NULL COMMENT '窗口交易日',
    `n` INTEGER NOT NULL COMMENT '样本数',
    `above` INTEGER NOT NULL COMMENT '均线上家数',
    `high` INTEGER NOT NULL COMMENT '新高数',
    `low` INTEGER NOT NULL COMMENT '新低数',
    `ma` DECIMAL(28, 10) NULL COMMENT '均线占比百分数',
    `net` DECIMAL(28, 10) NULL COMMENT '净新高占比百分数',

    PRIMARY KEY (`trade_date`, `period`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='趋势';

-- CreateTable
CREATE TABLE `calc_market_limit` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `limit_up_count` INTEGER NOT NULL COMMENT '涨停数',
    `limit_down_count` INTEGER NOT NULL COMMENT '跌停数',
    `broken_rate` DECIMAL(28, 10) NULL COMMENT '炸板率百分数',
    `seal_rate` DECIMAL(28, 10) NULL COMMENT '封板率百分数',
    `promotion_rate` DECIMAL(28, 10) NULL COMMENT '晋级率百分数',
    `consecutive_count` INTEGER NOT NULL COMMENT '连板家数',
    `max_board` INTEGER NOT NULL COMMENT '最高连板',

    PRIMARY KEY (`trade_date`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='短线涨跌停';

-- CreateTable
CREATE TABLE `calc_market_money_effect` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `caliber` VARCHAR(32) NOT NULL COMMENT '收益口径',
    `group` VARCHAR(32) NOT NULL COMMENT '昨日分组',
    `count` INTEGER NOT NULL COMMENT '样本数',
    `median` DECIMAL(28, 10) NULL COMMENT '中位涨幅百分数',
    `mean` DECIMAL(28, 10) NULL COMMENT '平均涨幅百分数',
    `up_rate` DECIMAL(28, 10) NULL COMMENT '上涨率百分数',
    `relative_median` DECIMAL(28, 10) NULL COMMENT '相对差百分点',
    `limit_up_count` INTEGER NOT NULL COMMENT '涨停数',
    `limit_down_count` INTEGER NOT NULL COMMENT '跌停数',

    PRIMARY KEY (`trade_date`, `caliber`, `group`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='短线赚钱效应';

-- CreateTable
CREATE TABLE `calc_index_metrics` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `market_cap` DECIMAL(28, 10) NULL COMMENT '总市值亿元',
    `pe` DECIMAL(28, 10) NULL COMMENT '滚动市盈率倍',
    `close` DECIMAL(28, 10) NOT NULL COMMENT '收盘点位',
    `high` DECIMAL(28, 10) NULL COMMENT '年内二百五十日高点',
    `pe_percentile` DECIMAL(28, 10) NULL COMMENT '市盈率分位',
    `r1` DECIMAL(28, 10) NULL COMMENT '收益率百分数r1',
    `r5` DECIMAL(28, 10) NULL COMMENT '收益率百分数r5',
    `r20` DECIMAL(28, 10) NULL COMMENT '收益率百分数r20',
    `r60` DECIMAL(28, 10) NULL COMMENT '收益率百分数r60',
    `ytd` DECIMAL(28, 10) NULL COMMENT '收益率百分数ytd',
    `r250` DECIMAL(28, 10) NULL COMMENT '收益率百分数r250',

    INDEX `calc_index_metrics_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='指数展示指标';

-- CreateTable
CREATE TABLE `calc_etf_metrics` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `ts_code` VARCHAR(16) NOT NULL COMMENT '证券代码',
    `nav` DECIMAL(28, 10) NULL COMMENT '单位净值元',
    `nav_change_pct` DECIMAL(28, 10) NULL COMMENT '净值涨跌幅百分数',
    `scale` DECIMAL(28, 10) NULL COMMENT '规模亿元',
    `share_change` DECIMAL(28, 10) NULL COMMENT '份额变化亿份',

    INDEX `calc_etf_metrics_ts_code_trade_date_idx`(`ts_code`, `trade_date`),
    INDEX `calc_etf_metrics_trade_date_scale_idx`(`trade_date`, `scale`),
    INDEX `calc_etf_metrics_trade_date_nav_change_pct_idx`(`trade_date`, `nav_change_pct`),
    PRIMARY KEY (`trade_date`, `ts_code`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='基金每日指标';

-- CreateTable
CREATE TABLE `calc_funds_summary` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `amount` DECIMAL(28, 10) NULL COMMENT '成交额亿元',
    `average` DECIMAL(28, 10) NULL COMMENT '前二十日均额亿元',
    `relative` DECIMAL(28, 10) NULL COMMENT '相对成交倍数',

    PRIMARY KEY (`trade_date`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='资金汇总';

-- CreateTable
CREATE TABLE `user_account` (
    `id` VARCHAR(191) NOT NULL COMMENT '唯一标识',
    `name` VARCHAR(191) NOT NULL COMMENT '昵称',
    `email` VARCHAR(191) NOT NULL COMMENT '邮箱',
    `email_verified` BOOLEAN NOT NULL COMMENT '邮箱验证',
    `image` TEXT NULL COMMENT '头像',
    `role` VARCHAR(32) NOT NULL COMMENT '角色',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '更新时间',

    UNIQUE INDEX `user_account_email_key`(`email`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='用户';

-- CreateTable
CREATE TABLE `user_session` (
    `id` VARCHAR(191) NOT NULL COMMENT '唯一标识',
    `user_id` VARCHAR(191) NOT NULL COMMENT '用户编号',
    `expires_at` DATETIME(3) NOT NULL COMMENT '失效时间',
    `token` VARCHAR(191) NOT NULL COMMENT '会话标识',
    `ip_address` VARCHAR(191) NULL COMMENT '地址',
    `user_agent` TEXT NULL COMMENT '客户端',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '更新时间',

    UNIQUE INDEX `user_session_token_key`(`token`),
    INDEX `user_session_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='登录会话';

-- CreateTable
CREATE TABLE `user_identity` (
    `id` VARCHAR(191) NOT NULL COMMENT '唯一标识',
    `user_id` VARCHAR(191) NOT NULL COMMENT '用户编号',
    `account_id` VARCHAR(191) NOT NULL COMMENT '账号',
    `provider_id` VARCHAR(191) NOT NULL COMMENT '认证方式',
    `access_token` TEXT NULL COMMENT '访问令牌',
    `refresh_token` TEXT NULL COMMENT '刷新令牌',
    `id_token` TEXT NULL COMMENT '身份令牌',
    `access_token_expires_at` DATETIME(3) NULL COMMENT '访问到期',
    `refresh_token_expires_at` DATETIME(3) NULL COMMENT '刷新到期',
    `scope` TEXT NULL COMMENT '权限',
    `password` TEXT NULL COMMENT '密码哈希',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '更新时间',

    INDEX `user_identity_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='认证凭证';

-- CreateTable
CREATE TABLE `user_verification` (
    `id` VARCHAR(191) NOT NULL COMMENT '唯一标识',
    `identifier` VARCHAR(191) NOT NULL COMMENT '验证对象',
    `value` TEXT NOT NULL COMMENT '验证值',
    `expires_at` DATETIME(3) NOT NULL COMMENT '过期时间',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '更新时间',

    INDEX `user_verification_identifier_idx`(`identifier`),
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='用户验证';

-- CreateTable
CREATE TABLE `sys_collection_task` (
    `dataset` VARCHAR(32) NOT NULL COMMENT '数据集',
    `first` DATE NOT NULL COMMENT '起始交易日',
    `end` DATE NOT NULL COMMENT '截止交易日',
    `reliable` BOOLEAN NOT NULL COMMENT '名称可靠',
    `status` VARCHAR(16) NOT NULL COMMENT '任务状态',
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '更新时间',

    PRIMARY KEY (`dataset`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='任务窗口';

-- CreateTable
CREATE TABLE `sys_collection_log` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `dataset` VARCHAR(32) NOT NULL COMMENT '数据集',
    `status` VARCHAR(16) NOT NULL COMMENT '状态',
    `count` INTEGER NOT NULL COMMENT '记录数',
    `reason` VARCHAR(191) NULL COMMENT '原因',
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '更新时间',

    INDEX `sys_collection_log_dataset_status_trade_date_idx`(`dataset`, `status`, `trade_date`),
    PRIMARY KEY (`trade_date`, `dataset`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='采集进度';

-- CreateTable
CREATE TABLE `sys_data_quality` (
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `dataset` VARCHAR(32) NOT NULL COMMENT '数据集',
    `total` INTEGER NOT NULL COMMENT '预计数',
    `covered` INTEGER NOT NULL COMMENT '覆盖数',

    PRIMARY KEY (`trade_date`, `dataset`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='质量检查';

-- CreateTable
CREATE TABLE `sys_data_release` (
    `section` VARCHAR(32) NOT NULL COMMENT '模块',
    `trade_date` DATE NOT NULL COMMENT '交易日期',
    `first` DATE NOT NULL COMMENT '起始交易日',
    `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '发布时间',

    PRIMARY KEY (`section`)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci COMMENT='发布版本';

-- AddForeignKey
ALTER TABLE `user_session` ADD CONSTRAINT `user_session_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user_account`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `user_identity` ADD CONSTRAINT `user_identity_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user_account`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

