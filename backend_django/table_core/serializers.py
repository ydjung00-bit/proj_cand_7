from rest_framework import serializers


class LlmRecipeRequestSerializer(serializers.Serializer):
    item_name = serializers.CharField(
        max_length=60,
        required=True,
        error_messages={"required": "품목명(item_name)을 입력해주세요."},
    )
    origin_region = serializers.CharField(
        max_length=80, required=False, allow_blank=True, default=""
    )
    style = serializers.ChoiceField(
        choices=["home", "camping", "biz"],
        required=False,
        default="home",
    )
    category_type = serializers.CharField(
        max_length=20, required=False, allow_blank=True, default=""
    )
    market_id = serializers.IntegerField(required=False, allow_null=True)
    market_name = serializers.CharField(
        max_length=120, required=False, allow_blank=True, default=""
    )
