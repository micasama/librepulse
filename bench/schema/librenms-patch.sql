-- LibreNMS migrations newer than the squashed schema (2025_05_25) that touch the bench tables,
-- translated by hand from database/migrations/*.php (same commit as librenms-schema.sql).
-- Result: the column set of LibreNMS 26.12 for these tables.
ALTER TABLE ports_vlans MODIFY port_id INT UNSIGNED NOT NULL DEFAULT 0, MODIFY vlan INT UNSIGNED NOT NULL DEFAULT 0,
  MODIFY baseport INT UNSIGNED NOT NULL DEFAULT 0, MODIFY priority BIGINT UNSIGNED NOT NULL DEFAULT 0,
  MODIFY state VARCHAR(16) NOT NULL DEFAULT 'unknown', MODIFY cost INT UNSIGNED NOT NULL DEFAULT 0;   -- 2025_06_27
ALTER TABLE vlans DROP COLUMN vlan_mtu, ADD COLUMN vlan_state TINYINT(1) NOT NULL DEFAULT 1;          -- 2025_07_10
ALTER TABLE ports MODIFY port_descr_speed VARCHAR(255) NULL;                                          -- 2025_11_25
ALTER TABLE devices ADD COLUMN mtu_status TINYINT(1) NOT NULL DEFAULT 1;                              -- 2025_12_05
ALTER TABLE state_translations DROP COLUMN state_draw_graph;                                          -- 2026_03_27
ALTER TABLE devices MODIFY display VARCHAR(128) NOT NULL DEFAULT '',
  ADD COLUMN display_template VARCHAR(128) NULL AFTER display;                                        -- 2026_05_06
ALTER TABLE devices ADD COLUMN snmpEngineID VARCHAR(128) NULL AFTER sysObjectID;                      -- 2026_05_15
ALTER TABLE devices MODIFY status_reason VARCHAR(255) NOT NULL;                                       -- 2026_06_13
ALTER TABLE devices DROP COLUMN port, DROP COLUMN transport, DROP COLUMN timeout, DROP COLUMN retries,
  DROP COLUMN snmp_disable, DROP COLUMN port_association_mode;                                        -- 2026_09_22
ALTER TABLE devices DROP COLUMN last_ping, DROP COLUMN last_ping_timetaken, DROP COLUMN last_poll_attempted,
  DROP COLUMN agent_uptime;                                                                           -- 2026_09_26
ALTER TABLE sensors ADD COLUMN category VARCHAR(32) NULL AFTER `group`;                               -- 2026_10_18
ALTER TABLE mempools ADD COLUMN polling_method VARCHAR(32) NOT NULL DEFAULT 'snmp' AFTER device_id;   -- 2026_10_22
ALTER TABLE devices DROP COLUMN community, DROP COLUMN authname, DROP COLUMN authlevel, DROP COLUMN authpass,
  DROP COLUMN authalgo, DROP COLUMN cryptopass, DROP COLUMN cryptoalgo, DROP COLUMN snmpver;          -- 2026_10_25
ALTER TABLE processors DROP COLUMN entPhysicalIndex, MODIFY processor_usage INT NULL,
  ADD COLUMN processor_perc_warn_custom INT NULL AFTER processor_perc_warn;                            -- 2026_10_28
ALTER TABLE ports_fdb ADD COLUMN vlan INT UNSIGNED NULL AFTER mac_address, ADD INDEX ports_fdb_vlan_index (vlan),
  DROP INDEX ports_fdb_vlan_id_index, DROP COLUMN vlan_id;                                            -- 2026_11_04
ALTER TABLE sensors ADD COLUMN sensor_source VARCHAR(64) NULL AFTER sensor_type;                      -- 2026_12_02
