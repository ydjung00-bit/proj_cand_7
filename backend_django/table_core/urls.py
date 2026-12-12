from django.urls import path

from table_core import views

urlpatterns = [
    path("health", views.health_check, name="health"),
    path("markets", views.list_markets, name="markets"),
    path("seasonal/dashboard", views.seasonal_dashboard, name="seasonal-dashboard"),
    path("seasonal/today", views.seasonal_dashboard, name="seasonal-today-alias"),
    path("forecast/price-trends", views.forecast_price_trends, name="forecast-price-trends"),
    path("d2c/origin-match", views.d2c_origin_match, name="d2c-origin-match"),
    path("direct-farms", views.d2c_origin_match, name="direct-farms-alias"),
    path("places/recommend", views.places_recommend, name="places-recommend"),
    path("llm/recipe", views.llm_recipe_view, name="llm-recipe"),
    path("batch/run-detection", views.batch_run_detection, name="batch-run-detection"),
]
