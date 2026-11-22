# UART 鮑率誤差估算（虛構筆記）

ENTIRELY FICTIONAL SAMPLE - not related to any real product or company.

## 重點
- 除頻後的實際鮑率與目標值相差超過 2% 時，長封包容易出錯。
- 時脈 16 MHz、目標 115200 時，整數除頻的誤差約 2.1%。
- 改用分數除頻或換時脈可以把誤差壓到 0.5% 以下。

## 待確認
1. 對端裝置的容許誤差。
2. 溫度變化對內部 RC 振盪器的影響。
