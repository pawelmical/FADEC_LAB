package body Fadec_Controller is
   Active : Lesson := Fuel;
   Aborted, Disagreement : Boolean := False;

   procedure Select_Lesson (Item : Lesson) is
   begin
      Active := Item;
      Aborted := False;
      Disagreement := False;
   end Select_Lesson;

   function Clamp (Value, Low, High : Float) return Float is
     (Float'Min (High, Float'Max (Low, Value)));

   function Fuel_Only (Value : Float) return Outputs is
     ((Value, False, False));

   function Run_Fuel (Sample : Inputs; Target : Float) return Outputs is
     (Fuel_Only (Clamp (Clamp (Target, 0.22, 1.22),
                       Sample.Fuel_Applied - 0.50 * Sample.Dt,
                       Sample.Fuel_Applied + 0.25 * Sample.Dt)));

   function Step (Sample : Inputs) return Outputs is
      N2, Ceiling : Float;
   begin
      if Active = Start and then Sample.Current_Mode = Starting then
         -- TODO: ustaw Aborted, gdy odczyt, EGT lub czas wymagają przerwania.
         if Aborted then
            return Fuel_Only (0.0);
         elsif Sample.N2_A < 20.0 then
            return (0.0, True, False);
         else
            return (0.22, True, True);
         end if;
      elsif Sample.Current_Mode /= Running then
         return Fuel_Only (0.0);
      end if;

      case Active is
         when Fuel =>
            -- TODO: ogranicz wzrost i spadek, używając dawki z poprzedniego cyklu.
            return Fuel_Only (Sample.Fuel_Demand);
         when Start =>
            return Run_Fuel (Sample, Sample.Fuel_Demand);
         when Feedback =>
            -- TODO: do dawki z mapy dodaj poprawkę proporcjonalną do błędu N1.
            return Run_Fuel (Sample, Sample.Fuel_Demand);
         when Sensors =>
            -- TODO: użyj ważnego kanału i zapamiętaj rozbieżność.
            N2 := Sample.N2_A;
            Ceiling := (if Disagreement then 0.45
                        else 1.22 - 0.07 * Float'Max (0.0, N2 - 92.0));
            return Run_Fuel (Sample, Float'Min (Sample.Fuel_Demand, Ceiling));
      end case;
   end Step;
end Fadec_Controller;
